// The renderer's side of a China-hosted Live call: microphone audio goes up this socket, the
// provider's reply audio comes down it, and the vendor socket itself is opened here in the server,
// so the API key never reaches a page.
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocketServer } from "ws";
import {
  domesticEffectiveProvider, openDomesticSession, parseDomesticAudioContext,
  type DomesticAudioContext, type DomesticDelegation, type DomesticEvent, type DomesticSession, type DomesticSessionConfig,
} from "./live-domestic.ts";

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
  /** Automatic reconnect after a vendor session that was ready dropped. Defaults: 5 attempts, 500 ms doubling to 4 s. */
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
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
    // What the page is told about audio rates and provider name must be the transport actually opened:
    // a gateway Seeduplex call downlinks 24 kHz, unlike the aggregate's MOSS relay (48 kHz).
    const provider = domesticEffectiveProvider(config);
    this.#server.handleUpgrade(upgrade.req, upgrade.socket, upgrade.head, (ws) => {
      const log = this.#deps.log ?? (() => {});
      const retry = {
        maxAttempts: Math.max(0, this.#deps.retry?.maxAttempts ?? 5),
        baseDelayMs: Math.max(1, this.#deps.retry?.baseDelayMs ?? 500),
        maxDelayMs: Math.max(1, this.#deps.retry?.maxDelayMs ?? 4_000),
      };
      let session: DomesticSession | null = null;
      let finished = false;
      // Every open attempt and every abandonment gets a new generation. Events and delegation results
      // carrying an older generation are stale and can neither reach the page nor end the new session.
      let generation = 0;
      /** The renderer's latest mute choice, applied to whatever vendor session opens next. */
      let mutedChoice: boolean | undefined;
      /** A drop is only retried once some vendor session actually became ready. */
      let everReady = false;
      /** Reconnect attempts spent since the last ready session. */
      let retries = 0;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      /** A reconnect notice went out; the next ready announces recovery before the normal ready frame. */
      let awaitingReconnect = false;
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
      const clearRetryTimer = (): void => {
        if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
      };
      /** The only paths to `ended`: the person hung up, or no vendor session could ever be opened. */
      const end = (reason: string) => {
        if (finished) return;
        finished = true;
        generation += 1;
        clearRetryTimer();
        const current = session;
        session = null;
        log(`[live] call ended: ${reason}`);
        send(JSON.stringify({ kind: "ended", reason }));
        try { current?.close(); } catch { /* already gone */ }
        try { ws.close(1000, "ended"); } catch { /* already gone */ }
        onEnded(reason, spoken);
      };
      log(`[live] bridge open bot=${target.botId} provider=${config.provider} model=${config.model || "default"}`);
      const open = this.#deps.open ?? ((next: DomesticSessionConfig, onEvent: (event: DomesticEvent) => void) => openDomesticSession(next, onEvent, { log }));
      const playedMsOf = (value: unknown): number | undefined =>
        typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

      const handleDelegation = (gen: number, handoff: DomesticDelegation): void => {
        const delegate = this.#deps.delegate;
        if (!delegate) { session?.cancelDelegation(handoff.id, "no backend"); return; }
        void delegate({
          botId: target.botId, threadId: target.threadId, delegationId: handoff.id,
          objective: handoff.objective, context: handoff.context,
          timeoutMs: Math.min(handoff.timeoutMs ?? 15_000, 30_000),
        }).then((answer) => {
          // The call may have hung up or reconnected while the bot was thinking: the old handoff's
          // answer belongs to a vendor session that no longer exists and is never spoken into a new one.
          if (finished || gen !== generation) return;
          if (answer && answer.trim()) session?.commentary(answer, handoff.id);
          else session?.cancelDelegation(handoff.id, "no answer in time");
        }).catch((error: unknown) => {
          if (finished || gen !== generation) return;
          log(`[live] delegation failed: ${error instanceof Error ? error.message : String(error)}`);
          session?.cancelDelegation(handoff.id, "failed");
        });
      };

      const scheduleReconnect = (reason: string): void => {
        if (finished || retryTimer !== null) return;
        generation += 1;
        const dropped = session;
        session = null;
        if (dropped) { try { dropped.close("reconnecting"); } catch { /* already gone */ } }
        if (retries >= retry.maxAttempts) {
          // Out of automatic attempts: say so plainly, keep the page socket and microphone alive.
          // This is an error state for the person to see or hang up from, never a silent hang-up.
          awaitingReconnect = false;
          log(`[live] reconnect result=failed attempts=${retries} maxAttempts=${retry.maxAttempts} keepingOpen=1`);
          log(`[live] warning code=reconnect_exhausted attempts=${retries} keepingOpen=1`);
          send(JSON.stringify({ kind: "status", state: "failed", reason }));
          send(JSON.stringify({ kind: "warning", code: "reconnect_exhausted", reason }));
          return;
        }
        retries += 1;
        awaitingReconnect = true;
        const delayMs = Math.min(retry.maxDelayMs, retry.baseDelayMs * 2 ** (retries - 1));
        // Diagnostics: attempt counts and delays only, never the provider's reason text.
        log(`[live] reconnect attempt=${retries}/${retry.maxAttempts} delayMs=${delayMs}`);
        send(JSON.stringify({ kind: "status", state: "reconnecting", reason, attempt: retries, maxAttempts: retry.maxAttempts }));
        send(JSON.stringify({ kind: "reconnecting", attempt: retries, maxAttempts: retry.maxAttempts, delayMs, reason }));
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!finished) {
            log(`[live] reconnect start attempt=${retries}/${retry.maxAttempts}`);
            startSession();
          }
        }, delayMs);
        (retryTimer as unknown as { unref?: () => void }).unref?.();
      };

      const onOpenFailure = (error: unknown): void => {
        const reason = error instanceof Error ? error.message : String(error);
        if (!everReady) { end(reason); return; }
        scheduleReconnect(reason);
      };

      const handleUpstreamEvent = (gen: number, event: DomesticEvent): void => {
        if (finished || gen !== generation) return;
        if (event.kind === "audio") {
          // The context travels immediately before its PCM frame as its own control message; legacy
          // clients ignore the unknown kind and still receive the untouched binary audio.
          if (event.context) send(JSON.stringify({ kind: "audio.context", context: event.context }));
          send(event.pcm);
        } else if (event.kind === "ready") {
          const recoveredAfter = retries;
          everReady = true;
          retries = 0;
          if (awaitingReconnect) {
            awaitingReconnect = false;
            log(`[live] reconnect result=ok attempts=${recoveredAfter}`);
            send(JSON.stringify({ kind: "status", state: "reconnected" }));
          }
          send(JSON.stringify({ kind: "ready", provider: provider?.name ?? "", inputRate: provider?.inputRate ?? 16_000, outputRate: provider?.outputRate ?? 24_000 }));
        } else if (event.kind === "transcript") {
          keepSpoken(event.role, event.text);
          // Pass MOSS finality metadata through intact so the page can decide whether a final user
          // utterance is a hang-up request. Other providers omit both fields and keep their old frames.
          // Defensive: assistant captions are never final, even if a session handed one over as final.
          const final = event.role === "assistant" && event.final === true ? false : event.final;
          send(JSON.stringify({
            kind: "transcript", role: event.role, text: event.text,
            ...(final !== undefined ? { final } : {}),
            ...(event.transcriptKind !== undefined ? { transcriptKind: event.transcriptKind } : {}),
          }));
        } else if (event.kind === "interrupted") {
          const context: DomesticAudioContext = {};
          if (event.context?.runId) context.runId = event.context.runId;
          if (event.context?.turnId) context.turnId = event.context.turnId;
          if (event.context?.chunkId) context.chunkId = event.context.chunkId;
          send(JSON.stringify({
            kind: "interrupted",
            ...(Object.keys(context).length ? { context } : {}),
            ...(event.reason ? { reason: event.reason } : {}),
          }));
        } else if (event.kind === "warning") {
          send(JSON.stringify({
            kind: "warning", code: event.code, reason: event.reason,
            ...(event.providerCode ? { providerCode: event.providerCode } : {}),
          }));
        } else if (event.kind === "delegation") {
          handleDelegation(gen, event.delegation);
        } else if (event.kind === "disconnected" || event.kind === "ended") {
          // A vendor session that had been ready never ends the call by itself. Before the first
          // ready, an ended event is the vendor's clear explanation of why no session could open.
          if (!everReady) { end(event.reason); return; }
          scheduleReconnect(event.reason);
        }
        // voice_changed / configured are handshake receipts consumed inside the MOSS session.
      };

      const startSession = (): void => {
        if (finished) return;
        const gen = generation + 1;
        generation = gen;
        let opening: Promise<DomesticSession>;
        try {
          opening = open(config, (event) => handleUpstreamEvent(gen, event));
        } catch (error) {
          onOpenFailure(error);
          return;
        }
        void Promise.resolve(opening).then((opened) => {
          if (finished || gen !== generation) { try { opened.close(); } catch { /* already gone */ } return; }
          session = opened;
          if (mutedChoice !== undefined) {
            try { opened.setMuted?.(mutedChoice); } catch { /* the session may already be gone */ }
          }
        }, (error: unknown) => {
          if (finished || gen !== generation) return;
          onOpenFailure(error);
        });
      };

      // Listen before awaiting open: the renderer may unload or hang up while the vendor is still handshaking.
      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          // Audio cannot be sent before the session exists. While reconnecting `session` is null, and a
          // new vendor session drops microphone frames until its own configuration has been confirmed.
          session?.sendPcm(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
          return;
        }
        let control: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(String(data));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
          control = parsed as Record<string, unknown>;
        } catch { return; }
        if (control.type === "ack") {
          // Receipts must carry the chunk ids the page was given; nothing is guessed or filled in here.
          const context = parseDomesticAudioContext(control.context);
          if (context) session?.acknowledgePlayed(context);
        } else if (control.type === "interrupt") {
          // The person interrupted: stop the reply and report how much of that chunk was actually heard.
          session?.interrupt(playedMsOf(control.playedMs), parseDomesticAudioContext(control.context));
        } else if (control.type === "interrupt-ack") {
          // The player stopped after a vendor stop/interrupt and reports its real progress.
          // Missing, null, empty or partial context objects still reach the session: MOSS falls back
          // to its current open reply when no ids were supplied (a gap after the last acknowledged chunk).
          // A malformed non-object context is ignored rather than treated as "no context".
          const rawContext = control.context;
          const validShape = rawContext === undefined || rawContext === null || (typeof rawContext === "object" && !Array.isArray(rawContext));
          if (validShape) session?.reportStopped?.(parseDomesticAudioContext(rawContext) ?? {}, playedMsOf(control.playedMs));
        } else if (control.type === "mute" && typeof control.muted === "boolean") {
          mutedChoice = control.muted;
          session?.setMuted?.(control.muted);
        } else if (control.type === "close") end("hung up");
      });
      ws.on("close", () => {
        if (finished) return;
        finished = true;
        generation += 1;
        clearRetryTimer();
        const current = session;
        session = null;
        try { current?.close(); } catch { /* already gone */ }
      });
      startSession();
    });
  }

  close(): void {
    this.#server.close();
  }
}
