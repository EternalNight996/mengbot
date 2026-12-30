// The voice routes: whether a voice is ready, the provider's voices (searched, or one pasted by ID or link), adding an
// ElevenLabs Voice Library voice to My Voices, and speaking a line. Scopes are keyed by path in server/request-auth.ts.
import type { AppConfig } from "../config.ts";
import { redactSecretsInText } from "../redact.ts";
import * as tts from "../tts/index.ts";
import { toUtterances, VOICE_FIRST_BLOCK_MAX_CHARS } from "../tts/speech-text.ts";
import { appendUsage } from "../usage/usage-ledger.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface TtsRouteDeps {
  config(): AppConfig;
  /** When present, a successful utterance is recorded in the local usage ledger (never as provider-reported). */
  dataDir?: string;
  /** Test seam for the fire-and-forget ledger write; production uses appendUsage directly. */
  recordUsage?: typeof appendUsage;
}

export function createTtsRoutes(deps: TtsRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, json, readBody }) => {
    // Read-only effective routing for the speech UI: real platform/model/voice, never a credential.
    if (method === "GET" && (path === "/api/speech/routing" || path === "/api/tts/routing" || path === "/api/voice/status")) {
      return json(res, 200, tts.describeSpeechRouting(deps.config()));
    }
    if (!path.startsWith("/api/tts/")) return PASS;
    const cfg = deps.config();
    if (method === "POST" && path === "/api/tts/prepare") {
      const body = await readBody(req);
      // Replies speak while they are still being written, from text no stored message has scrubbed yet: held secrets
      // are known only here, so they are masked here. The first block is short so the first sound comes soon.
      const text = redactSecretsInText(String(body.text ?? ""));
      return json(res, 200, {
        ready: tts.voiceReady(cfg, typeof body.voiceId === "string" ? body.voiceId : undefined),
        utterances: toUtterances(text, { firstBlockMaxChars: VOICE_FIRST_BLOCK_MAX_CHARS }),
      });
    }
    if (method === "GET" && path === "/api/tts/voices") {
      try {
        const search = {
          query: url.searchParams.get("q")?.slice(0, 200),
          current: url.searchParams.get("current") ?? undefined,
        };
        return json(res, 200, { voices: await tts.listVoices(cfg, undefined, search) });
      } catch (e) {
        return json(res, 200, { voices: [], error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (method === "POST" && path === "/api/tts/voices/add") {
      const body = await readBody(req);
      const id = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9]{1,128}$/.test(value) ? value : "");
      const publicOwnerId = id(body.publicOwnerId);
      const voiceId = id(body.voiceId);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
      if (!publicOwnerId || !voiceId || !name) return json(res, 400, { error: "publicOwnerId, voiceId and name required" });
      try {
        return json(res, 200, { voiceId: await tts.addSharedVoice(cfg, publicOwnerId, voiceId, name) });
      } catch (e) {
        return json(res, 502, { error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (method === "POST" && path === "/api/tts/speak") {
      const body = await readBody(req);
      const text = String(body.text ?? "").trim();
      if (!text) return json(res, 400, { error: "text required" });
      // A hard ceiling, so an arbitrary local request cannot turn the hosted voice account into an unbounded billable job.
      if (text.length > 500) return json(res, 413, { error: "voice utterances are limited to 500 characters" });
      try {
        const audio = await tts.speak(cfg, text, typeof body.voiceId === "string" ? body.voiceId : undefined);
        const audit = deps.dataDir ? {
          dir: deps.dataDir, model: tts.billingModel(cfg), units: tts.billingUnits(cfg, text),
          field: (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "",
        } : null;
        res.writeHead(200, {
          "content-type": audio.mime,
          "content-length": String(audio.bytes.byteLength),
          "cache-control": "no-store",
        });
        res.end(Buffer.from(audio.bytes));
        if (audit) {
          // Accounting is queued after the audio response: a slow disk never delays playback, and a failed ledger
          // write is swallowed here (never an unhandled rejection, never a failed/duplicated speak response).
          // It records our own character count only; no provider-reported usage exists, so it is never marked reported.
          try {
            void (deps.recordUsage ?? appendUsage)(audit.dir, {
              botId: audit.field(body.botId, 120) || "local-tts",
              botName: audit.field(body.botName, 120) || "Speech",
              threadId: audit.field(body.threadId, 160) || "speech",
              instanceId: "tts", driverKind: "tts", model: audit.model,
              input: 0, output: 0, unit: "character", units: audit.units, costUsd: null,
              trigger: { kind: "owner" },
            }, { estimate: false }).catch(() => false);
          } catch { /* local accounting is best-effort and never changes the already-sent audio response */ }
        }
        return;
      } catch (e) {
        if (e instanceof tts.NoVoiceConfigured) return json(res, 409, { error: e.message });
        const status = (e as { status?: unknown } | null)?.status;
        if (status === 401 || status === 402 || status === 403) {
          const failure = (e as { failure?: { topupUrl?: string; message?: string } }).failure;
          return json(res, status, {
            error: e instanceof Error ? e.message : String(e),
            ...(status === 402 ? { failure: "insufficient_balance" } : {}),
            ...(status === 402 && failure?.topupUrl ? { topup_url: failure.topupUrl } : {}),
          });
        }
        return json(res, 502, { error: e instanceof Error ? e.message : String(e) });
      }
    }
    return PASS;
  };
}
