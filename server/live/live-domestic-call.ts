// The renderer's side of a China-hosted Live call: microphone audio goes up this socket, the
// provider's reply audio comes down it, and the vendor socket itself is opened here in the server,
// so the API key never reaches a page.
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocketServer } from "ws";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { openDomesticSession, type DomesticEvent, type DomesticSession, type DomesticSessionConfig } from "./live-domestic.ts";

/** What the voice model is told about the bot it speaks for: its name, its job, and that it answers as itself.
 * The vendor model is the one talking, so this is the whole persona the call has. */
export function domesticLiveInstructions(bot: { name?: string; title?: string; description?: string } | null | undefined, role?: { name?: string; prompt?: string } | null): string {
  const oneLine = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const name = oneLine(role?.name) || oneLine(bot?.name) || "the assistant";
  const title = oneLine(bot?.title);
  const description = oneLine(bot?.description).slice(0, 400);
  const style = (role?.prompt ?? "").trim().slice(0, 8_000);
  return [
    `You are the voice of ${name}${title ? `, ${title}` : ""}, an agent that runs in MengBot on this computer.${description ? ` ${description}` : ""}`,
    ...(style ? [`The person gave you this character and speaking style for calls; keep it in every reply: ${style}`] : []),
    // The vendor's model is only the mouth: the bot that owns the chat is the one that knows the files, the tools and
    // the conversation, so every request goes there instead of being answered from the voice model's own knowledge.
    "You are only the voice: you cannot read files, run tools, look things up or answer from your own knowledge.",
    "For every request from the user, delegate it to the backend at once. You may say one short filler such as \"One moment\" before you do.",
    "When the backend's answer arrives, speak it in the first person, word for word, and add no facts of your own.",
    "If the backend cannot answer, say so in one short sentence and offer to try again.",
    "To the user you are one assistant, and you never mention a backend, a voice layer, or another model doing the work.",
    "Speak the language the user speaks, keep replies to one or two sentences, and stop when the user interrupts.",
  ].join("\n");
}

/** The first words of a call: the role's own opening line (or the default hello), with {name} replaced by its call name. */
export function domesticLiveGreeting(bot: { name?: string } | null | undefined, role?: { name?: string; greeting?: string; greetingEnabled?: boolean } | null): string {
  const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const name = clean(role?.name) || clean(bot?.name) || "您的智能助手";
  const template = (role?.greeting ?? "").trim();
  const line = (template || "您好，我是{name}，请问有什么可以帮到您？").replace(/\{name\}/g, name);
  return line.slice(0, 2_000);
}

export interface DomesticUpgrade {
  readonly req: IncomingMessage;
  readonly socket: Socket;
  readonly head: Buffer;
}

/** One spoken request the voice handed to the app's own bot. */
export interface DomesticHandoff {
  botId: string;
  threadId: string;
  delegationId: string;
  objective: string;
  context: Array<{ role: string; content: string }>;
  timeoutMs: number;
}

export interface DomesticCallDeps {
  log?: (line: string) => void;
  /** Opens the vendor session; a test passes a fake one. */
  open?: (config: DomesticSessionConfig, onEvent: (event: DomesticEvent) => void) => Promise<DomesticSession>;
  /** Runs the app's bot for a spoken request: what it should say is spoken back; null cancels the delegation. */
  delegate?: (handoff: DomesticHandoff) => Promise<string | null>;
}

export class DomesticLiveCalls {
  readonly #server = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 512 * 1024 });
  readonly #deps: DomesticCallDeps;

  constructor(deps: DomesticCallDeps = {}) {
    this.#deps = deps;
  }

  /** Answers the handshake the route authorized and runs one call on the socket. */
  accept(
    upgrade: DomesticUpgrade,
    config: DomesticSessionConfig,
    target: { botId: string; threadId: string },
    onEnded: (reason: string, spoken?: readonly { role: "user" | "assistant"; text: string }[]) => void = () => {},
  ): void {
    const provider = domesticLiveProvider(config.provider);
    this.#server.handleUpgrade(upgrade.req, upgrade.socket, upgrade.head, (ws) => {
      let session: DomesticSession | null = null;
      let finished = false;
      // The renderer can mute while session.create is still in flight. Remember its latest choice for the session we open.
      let pendingMuted: boolean | undefined;
      // 转写：只留「说定」的那一句（updated 会被 done 覆盖），按出现顺序排。
      const spoken: Array<{ role: "user" | "assistant"; text: string }> = [];
      const keepSpoken = (role: "user" | "assistant", text: string) => {
        const line = text.trim();
        if (!line) return;
        const last = spoken[spoken.length - 1];
        if (last && last.role === role) spoken[spoken.length - 1] = { role, text: line };
        else spoken.push({ role, text: line });
        if (spoken.length > 200) spoken.shift();
      };
      const send = (data: string | Buffer) => {
        if (ws.readyState === ws.OPEN) ws.send(data);
      };
      const end = (reason: string) => {
        if (finished) return;
        finished = true;
        log(`[live] call ended: ${reason}`);
        send(JSON.stringify({ kind: "ended", reason }));
        try { ws.close(1000, "ended"); } catch { /* already gone */ }
        onEnded(reason, spoken);
      };
      const log = this.#deps.log ?? (() => {});
      log(`[live] bridge open bot=${target.botId} provider=${config.provider} model=${config.model || "default"}`);
      const open = this.#deps.open ?? ((next: DomesticSessionConfig, onEvent: (event: DomesticEvent) => void) => openDomesticSession(next, onEvent, { log }));
      // Listen before awaiting open: the renderer may unload or hang up while the vendor is still handshaking.
      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          // Audio cannot be sent before the session exists; in particular, never replay stale microphone chunks after it opens.
          session?.sendPcm(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
          return;
        }
        let control: { type?: unknown; muted?: unknown; context?: { runId?: string; turnId?: string; chunkId?: string } };
        try { control = JSON.parse(String(data)); } catch { return; }
        if (control.type === "ack") session?.acknowledgePlayed(control.context ?? {});
        else if (control.type === "interrupt") session?.interrupt();
        else if (control.type === "mute" && typeof control.muted === "boolean") {
          if (session) session.setMuted?.(control.muted);
          else pendingMuted = control.muted;
        }
        else if (control.type === "close") end("hung up");
      });
      ws.on("close", () => { finished = true; session?.close(); });
      void open(config, (event) => {
        if (finished) return;
        if (event.kind === "audio") send(event.pcm);
        else if (event.kind === "ready") {
          send(JSON.stringify({ kind: "ready", provider: provider?.name ?? "", inputRate: provider?.inputRate ?? 16_000, outputRate: provider?.outputRate ?? 24_000 }));
        } else if (event.kind === "transcript") {
          keepSpoken(event.role, event.text);
          send(JSON.stringify({ kind: "transcript", role: event.role, text: event.text }));
        }
        else if (event.kind === "interrupted") send(JSON.stringify({ kind: "interrupted" }));
        else if (event.kind === "delegation") {
          // The voice asked the bot to do the work: run the bot, then speak what it answered.
          const handoff = event.delegation;
          const delegate = this.#deps.delegate;
          if (!delegate) { session?.cancelDelegation(handoff.id, "no backend"); return; }
          void delegate({
            botId: target.botId, threadId: target.threadId, delegationId: handoff.id,
            objective: handoff.objective, context: handoff.context,
            timeoutMs: Math.min(handoff.timeoutMs ?? 15_000, 30_000),
          }).then((spoken) => {
            if (finished) return;
            if (spoken && spoken.trim()) session?.commentary(spoken, handoff.id);
            else session?.cancelDelegation(handoff.id, "no answer in time");
          }).catch((error: unknown) => {
            if (finished) return;
            this.#deps.log?.(`[live] delegation failed: ${error instanceof Error ? error.message : String(error)}`);
            session?.cancelDelegation(handoff.id, "failed");
          });
        }
        else end(event.reason);
      }).then((opened) => {
        session = opened;
        if (finished) { opened.close(); return; }
        if (pendingMuted !== undefined) {
          const muted = pendingMuted;
          pendingMuted = undefined;
          opened.setMuted?.(muted);
        }
      }).catch((error: unknown) => {
        end(error instanceof Error ? error.message : String(error));
      });
    });
  }

  close(): void {
    this.#server.close();
  }
}
