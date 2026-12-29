// server/runtime/skills.ts
// 技能/MCP 工具面：技能清单、工具结果缓冲、技能决议。
import { loadBundledSkills, mergeSkills, loadUserSkills } from "../skill/skill-library.ts";
import { join } from "node:path";
import { DATA_DIR, saveConfig } from "../config.ts";
import { store, cfg, registry } from "./context.ts";
import { parseToolScope } from "../../shared/tool-scope.ts";
import { parseWorkMode } from "../../shared/work-mode.ts";
import { workModeEffectiveScope } from "../../shared/work-mode-tools.ts";
import { stallLimitMs } from "../turn/turn-watchdog.ts";
import { listStagedSkillWrites, rejectStagedSkillWrite, getStagedSkillWrite, applyStagedSkillWrite } from "../skills.ts";
import { appendDecision } from "../decision-log.ts";
import { createHash } from "node:crypto";
import { skillReferencesSha256 } from "../skill/skill-storage.ts";
import { ServerResponse } from "node:http";
import { json } from "../harness/http.ts";
import { ToolResults } from "../tool/tool-results.ts";

export const bundledSkills = loadBundledSkills();

export const availableSkills = () => mergeSkills(bundledSkills, loadUserSkills(join(DATA_DIR, "skills")));

export function toolScopeForTurn(botId: string) {
  const bot = store.bot(botId);
  if (!bot) throw Object.assign(new Error("no such bot"), { status: 404 });
  const parsed = parseToolScope(bot.toolScope);
  if (!parsed.ok) throw Object.assign(new Error("This bot's tool selection is invalid. Open Access settings and save a valid selection before starting a turn."), { status: 409, code: "tool_scope" });
  const mode = parseWorkMode(bot.workMode);
  if (mode === "standard") return parsed.scope;
  // chat / minimal: the mode's native tool list intersected with the owner's selection. An engine that cannot
  // enforce the narrowed native tools fails this turn up front (409) — it never falls back to every tool.
  const effective = workModeEffectiveScope(mode, parsed.scope, registry.get(bot.modelSelection.instanceId)?.driverKind);
  if (!effective.ok) throw Object.assign(new Error(effective.error), { status: 409, code: effective.code });
  return effective.scope;
}

/** The engine-native tool names a chat/minimal turn keeps after intersecting with the owner's selection; undefined = standard. */
export function workModeToolsForTurn(botId: string, driverKind?: string): string[] | undefined {
  const bot = store.bot(botId);
  if (!bot) return undefined;
  const mode = parseWorkMode(bot.workMode);
  if (mode === "standard") return undefined;
  const parsed = parseToolScope(bot.toolScope);
  if (!parsed.ok) return [];
  const effective = workModeEffectiveScope(mode, parsed.scope, driverKind ?? registry.get(bot.modelSelection.instanceId)?.driverKind);
  return effective.ok ? effective.tools : [];
}

export const toolMessageByItem = new Map<string, string>();

export const TURN_STALL_MS = Math.max(60_000, stallLimitMs(process.env.MB_TURN_STALL_MS, 20 * 60_000));

export const TOOL_STALL_MS = Math.max(TURN_STALL_MS, stallLimitMs(process.env.MB_TOOL_STALL_MS, 2 * 60 * 60_000));

export const TOOL_RESULTS_DIR = join(DATA_DIR, "tool-results");

export const TOOL_RESULT_SPILL_MAX = 512 * 1024;

export function stagedSkillListing(staged: ReturnType<typeof listStagedSkillWrites>[number]) {
  const { files: _files, baseSha256: _baseSha256, baseAppliedStageId: _baseAppliedStageId, ...listing } = staged;
  return listing;
}

export function stagedSkillCleanupsForThread(threadId: string): Array<{ botId: string; stagedId: string }> {
  const directOwner = store.botByThread(threadId)?.id;
  const seen = new Set<string>();
  const cleanups: Array<{ botId: string; stagedId: string }> = [];
  for (const message of store.messagesFor(threadId)) {
    const request = message.card?.skillRequest;
    const botId = message.from?.botId ?? directOwner;
    if (!request || !botId) continue;
    const key = `${botId}:${request.stagedId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cleanups.push({ botId, stagedId: request.stagedId });
  }
  return cleanups;
}

export function rejectDeletedThreadSkillStages(cleanups: Array<{ botId: string; stagedId: string }>): void {
  for (const cleanup of cleanups) rejectStagedSkillWrite(cleanup.botId, cleanup.stagedId);
}

export function resolveSkillRequest(args: {
  botId: string;
  botName?: string;
  threadId: string;
  requestId: string;
  behavior: "allow" | "deny" | "answer";
  reviewedSha256?: string;
}):
  | { claimed: false }
  | { claimed: true; status: number; error: string }
  | { claimed: true; outcome: "allowed-once" | "rejected"; alreadySettled?: true } {
  const message = store.messagesFor(args.threadId).find(
    (candidate) => candidate.card?.requestId === args.requestId && candidate.card.skillRequest,
  );
  const card = message?.card;
  const request = card?.skillRequest;
  if (!request || !card || !message) return { claimed: false };
  if (request.botId !== args.botId) {
    return { claimed: true, status: 403, error: "this skill request belongs to a different bot" };
  }
  if (card.answered || card.dismissed) {
    const cleanup = rejectStagedSkillWrite(args.botId, request.stagedId);
    if ("applied" in cleanup && cleanup.applied && card.answered !== "allow") {
      store.patchMessage(args.threadId, message.id, {
        card: { ...card, answered: "allow", dismissed: false, held: undefined },
      });
      return { claimed: true, outcome: "allowed-once", alreadySettled: true };
    }
    return { claimed: true, outcome: card.answered === "allow" ? "allowed-once" : "rejected", alreadySettled: true };
  }
  if (args.behavior !== "allow") {
    const rejected = rejectStagedSkillWrite(args.botId, request.stagedId);
    if ("error" in rejected && rejected.error !== "no such staged skill") {
      return { claimed: true, status: 409, error: rejected.error };
    }
    if ("applied" in rejected) {
      store.patchMessage(args.threadId, message.id, {
        card: { ...card, answered: "allow", dismissed: false, held: undefined },
      });
      appendDecision(DATA_DIR, {
        threadId: args.threadId,
        requestId: args.requestId,
        botId: args.botId,
        botName: args.botName,
        tool: card.tool,
        summary: card.subtitle,
        decision: "user-approved",
        source: "user",
      });
      return { claimed: true, outcome: "allowed-once" };
    }
    store.patchMessage(args.threadId, message.id, {
      card: { ...card, answered: "deny", dismissed: true, held: undefined },
    });
    appendDecision(DATA_DIR, {
      threadId: args.threadId,
      requestId: args.requestId,
      botId: args.botId,
      botName: args.botName,
      tool: card.tool,
      summary: card.subtitle,
      decision: "user-denied",
      source: "user",
    });
    return { claimed: true, outcome: "rejected" };
  }
  if (typeof request.preview !== "string" || typeof request.sha256 !== "string") {
    return {
      claimed: true,
      status: 409,
      error: "this proposal was created by an older build — deny it and ask the bot to create it again",
    };
  }
  if (args.reviewedSha256 !== request.sha256) {
    return {
      claimed: true,
      status: 409,
      error: "reviewedSha256 must match the skill shown on the approval card",
    };
  }
  const previewSha256 = createHash("sha256").update(request.preview).digest("hex");
  if (previewSha256 !== request.sha256 || skillReferencesSha256(request.references ?? []) !== request.referencesSha256) {
    return { claimed: true, status: 422, error: "the skill preview changed after review — deny and recreate it" };
  }
  const staged = getStagedSkillWrite(args.botId, request.stagedId);
  if (!staged) {
    const replayed = applyStagedSkillWrite(args.botId, request.stagedId, {
      expectedSha256: request.sha256,
      expectedReferencesSha256: request.referencesSha256 ?? null,
    });
    if (
      "error" in replayed ||
      replayed.name !== request.name ||
      replayed.source !== request.source
    ) {
      return {
        claimed: true,
        status: 422,
        error: "the staged skill no longer matches this approval card",
      };
    }
    const patched = store.patchMessage(args.threadId, message.id, {
      card: { ...card, answered: "allow", held: undefined },
    });
    if (!patched) {
      return { claimed: true, status: 409, error: "the learned-skill approval card is no longer available" };
    }
    appendDecision(DATA_DIR, {
      threadId: args.threadId,
      requestId: args.requestId,
      botId: args.botId,
      botName: args.botName,
      tool: card.tool,
      summary: card.subtitle,
      decision: "user-approved",
      source: "user",
    });
    return { claimed: true, outcome: "allowed-once" };
  }
  if (
    request.requestId !== args.requestId ||
    request.threadId !== args.threadId ||
    staged.action !== request.action ||
    staged.name !== request.name ||
    staged.source !== request.source ||
    staged.sha256 !== request.sha256 ||
    staged.referencesSha256 !== request.referencesSha256
  ) {
    return { claimed: true, status: 422, error: "the staged skill no longer matches this approval card" };
  }
  const applied = applyStagedSkillWrite(args.botId, request.stagedId, {
    expectedSha256: request.sha256,
    expectedReferencesSha256: request.referencesSha256 ?? null,
    onApplied: () => {
      const patched = store.patchMessage(args.threadId, message.id, {
        card: { ...card, answered: "allow", held: undefined },
      });
      if (!patched) throw new Error("the learned-skill approval card is no longer available");
    },
  });
  if ("error" in applied) {
    store.patchMessage(args.threadId, message.id, {
      card: { ...card, held: applied.error },
    });
    return { claimed: true, status: 422, error: applied.error };
  }
  appendDecision(DATA_DIR, {
    threadId: args.threadId,
    requestId: args.requestId,
    botId: args.botId,
    botName: args.botName,
    tool: card.tool,
    summary: card.subtitle,
    decision: "user-approved",
    source: "user",
  });
  return { claimed: true, outcome: "allowed-once" };
}

export function sendSkillResolution(
  res: ServerResponse,
  result: ReturnType<typeof resolveSkillRequest>,
): boolean {
  if (!result.claimed) return false;
  if ("error" in result) {
    json(res, result.status, { error: result.error });
    return true;
  }
  json(res, 200, { ok: true, outcome: result.outcome, alreadySettled: result.alreadySettled });
  return true;
}

export function persistMcpServers(next: Record<string, unknown>): void {
  saveConfig({ mcpServers: next });
  cfg.mcpServers = next;
}

export const toolResults = new ToolResults();
