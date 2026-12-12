// server/runtime/channels.ts
// 频道、房间路由与公开 URL 判定。
import { DESKTOP_MANAGED, cfg, store } from "./context.ts";
import { normalizeCustomDomain } from "../custom-domain.ts";
import { sameAudience } from "../bot/bot-visibility.ts";
import { type GroupRecord, type GroupDefaultResponder, type Message } from "../store.ts";
import { checkedMemberIds } from "./answers.ts";
import { fitsOnOneLine } from "../bot/bot-profile.ts";
import { checkedGroupResponder } from "../routes/groups.ts";
import { validateBotCwd } from "../bot/bot-cwd.ts";
import { deciderReady } from "../decider/index.ts";
import { createCloudMoveRoutes } from "../cloud/cloud-move-http.ts";
import { createMarketIconRoute } from "../routes/market-icons.ts";
import { DATA_DIR } from "../config.ts";

export const WEBHOOK_PUBLIC_URL = process.env.MB_WEBHOOK_PUBLIC_URL || undefined;

export const FALLBACK_PUBLIC_URL = process.env.MB_PUBLIC_URL?.trim().replace(/\/+$/, "") || null;

export function savedCustomDomain(): string | null {
  if (DESKTOP_MANAGED || !cfg.customDomain) return null;
  try { return normalizeCustomDomain(cfg.customDomain); }
  catch { return null; }
}

export function publicUrl(): string | null { return savedCustomDomain() ?? FALLBACK_PUBLIC_URL; }

export function roomAudienceConflict(memberIds: readonly string[], existing: readonly string[] = []): string | null {
  const members = memberIds.flatMap((id) => {
    const bot = store.bot(id);
    return bot ? [bot] : [];
  });
  for (const added of members.filter((bot) => !existing.includes(bot.id))) {
    const other = members.find((bot) => bot.id !== added.id && !sameAudience(bot.visibility, added.visibility));
    if (other) {
      return `Bots in one room must be visible to the same people. ${added.name} and ${other.name} are not: give them the same visibility first, or use separate rooms.`;
    }
  }
  return null;
}

export function createChannel(value: unknown): GroupRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Object.assign(new Error("channel must be a JSON object"), { status: 400 });
  }
  const body = value as Record<string, unknown>;

  const roster = checkedMemberIds(body.memberIds);
  if (!roster.ok) throw Object.assign(new Error(roster.error), { status: 400 });
  const { memberIds } = roster;
  const audienceConflict = roomAudienceConflict(memberIds);
  if (audienceConflict) throw Object.assign(new Error(audienceConflict), { status: 400 });
  if (body.name !== undefined && typeof body.name !== "string") {
    throw Object.assign(new Error("channel name must be a string"), { status: 400 });
  }
  const name = body.name?.trim() || `${store.bot(memberIds[0])!.name} & co.`;
  if (name.length > 100) throw Object.assign(new Error("channel name must be at most 100 characters"), { status: 400 });
  if (!fitsOnOneLine(name)) throw Object.assign(new Error("room name must fit on one line"), { status: 400 });
  let section: string | undefined;
  if (body.section !== undefined && body.section !== null) {
    if (typeof body.section !== "string") throw Object.assign(new Error("context must be a string"), { status: 400 });
    section = body.section.trim() || undefined;
    if (section && section.length > 60) {
      throw Object.assign(new Error("context must be at most 60 characters"), { status: 400 });
    }
  }
  let cwd: string | undefined;
  if (body.cwd !== undefined && body.cwd !== null) {
    const checked = validateBotCwd(body.cwd);
    if (!checked.ok) throw Object.assign(new Error(checked.error), { status: 400 });
    cwd = checked.cwd ?? undefined;
  }
  let leadBotId: string | undefined;
  if (body.leadBotId !== undefined && body.leadBotId !== null) {
    if (typeof body.leadBotId !== "string" || !memberIds.includes(body.leadBotId)) {
      throw Object.assign(new Error("leadBotId must be one of the room's members"), { status: 400 });
    }
    leadBotId = body.leadBotId;
  }
  let setup:
    | { bulletin: string; defaultResponder: GroupDefaultResponder; completed: true }
    | undefined;
  if (body.setup !== undefined) {
    if (!body.setup || typeof body.setup !== "object" || Array.isArray(body.setup)) {
      throw Object.assign(new Error("setup must be an object"), { status: 400 });
    }
    const requested = body.setup as { bulletin?: unknown; defaultResponder?: unknown };
    if (typeof requested.bulletin !== "string") {
      throw Object.assign(new Error("setup.bulletin must be a string"), { status: 400 });
    }
    if (requested.bulletin.length > 12_000) {
      throw Object.assign(new Error("setup.bulletin must be at most 12000 characters"), { status: 400 });
    }
    const responder = checkedGroupResponder(requested.defaultResponder, memberIds);
    if (!responder) throw Object.assign(new Error("invalid setup.defaultResponder"), { status: 400 });
    setup = { bulletin: requested.bulletin, defaultResponder: responder, completed: true };
  }
  const withFolder = (base?: { bulletin?: string; defaultResponder?: GroupDefaultResponder; completed?: boolean }) =>
    base || cwd || leadBotId
      ? { ...(base ?? {}), ...(cwd ? { cwd } : {}), ...(leadBotId ? { leadBotId } : {}) }
      : undefined;
  return store.createGroup(name, memberIds, false, section, withFolder(setup ?? (deciderReady(cfg, "roomRouting") ? { defaultResponder: { kind: "auto" } } : undefined)));
}

export type RoutedBy = NonNullable<Message["routedBy"]>;

export const routedRoomReplies = new Map<string, { botId: string; routedBy: RoutedBy }>();

export const cloudMoveRoutes = createCloudMoveRoutes();

export const marketIconRoute = createMarketIconRoute({ dataDir: DATA_DIR });
