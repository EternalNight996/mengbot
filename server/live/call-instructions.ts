// System instructions for a domestic Live call, built with an explicit character budget so that the fixed rules and
// the persona can never be silently cut off by the vendor frame limits when memory notes are long.
//
//  - Seeduplex: the end-to-end model IS the bot speaking. It gets its persona, the background notes, an honest statement
//    of whether it may act on the person's behalf, and (only when the action bridge is enabled) the one bridge tool.
//    It is never told to "delegate to a backend": that MOSS-only mouthpiece template does not apply to it.
//  - MOSS: keeps the existing delegation prompt (`domesticLiveInstructions`) verbatim; background notes are appended
//    only into the space that is left inside the 8,000-character session.update limit.
import type { LiveTrackRole } from "../../shared/live-call-wire.ts";
import { CALL_BACKGROUND_MAX_CHARS, CALL_MOSS_BACKGROUND_MAX_CHARS, clipCallText, renderCallBackground, type CallContext } from "./call-context.ts";
import { domesticLiveInstructions } from "./live-domestic-call.ts";
import { SEEDUPLEX_INSTRUCTIONS_MAX, SEEDUPLEX_STYLE_MAX_CHARS } from "./live-seeduplex.ts";
import { MENGBOT_OPERATE_TOOL_NAME } from "./live-bridge-tool.ts";
import { LIVE_FAST_ACTION_TOOL_NAME } from "../../shared/live-fast-actions.ts";
import { liveRoleDisplayName } from "../../shared/live-role.ts";

/** The bot record fields the instructions use. */
export interface CallBotVoice { name?: string; title?: string; description?: string }

const oneLine = (value: string | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

/**
 * Seeduplex instructions (no budget applied here beyond the style slice; use buildCallInstructions for calls).
 * `style` overrides role.prompt when given (the budget allocator passes an already-shortened style).
 */
export function seeduplexLiveInstructions(
  bot: CallBotVoice | null | undefined,
  role?: Pick<LiveTrackRole, "name" | "prompt"> | null,
  options: { style?: string; toolsEnabled?: boolean } = {},
): string {
  const name = liveRoleDisplayName(role);
  const title = oneLine(bot?.title);
  const description = oneLine(bot?.description).slice(0, 400);
  const style = (options.style ?? role?.prompt ?? "").replaceAll("\u0000", "").trim().slice(0, SEEDUPLEX_STYLE_MAX_CHARS);
  const toolsEnabled = options.toolsEnabled === true;
  return [
    `You are ${name}${title ? `, ${title}` : ""}, speaking as yourself on a live voice call in MengBot on this computer.${description ? ` ${description}` : ""}`,
    ...(style ? [`The person gave you this character and speaking style for calls; keep it in every reply: ${style}`] : []),
    "You are the bot itself, not a relay and not only a voice: answer the person directly, in character and in the first person, using the persona above, what was said earlier in this conversation and the background notes provided here. Never mention a backend, a voice layer or another model doing the work.",
    "If you do not know something or are unsure, say so plainly or ask a short question; never invent facts about the person, earlier conversations or things you did.",
    ...(toolsEnabled ? [
      `When the person asks you to actually do something for them — send a message, look something up on their computer or the internet, open or use an app, read or write files, remember something for later, or anything else that needs acting outside this conversation — call the tool ${MENGBOT_OPERATE_TOOL_NAME} with one argument, request: the person's full request in their own words, keeping names, content, time and place.`,
      `You may first say one short filler such as "好的，我看一下。" You cannot perform those actions yourself; only the tool can. Never say something is done, sent, opened or remembered before the tool result comes back with ok: true, and then tell the person truthfully what the result says. If the result says ok: false, explain the failure or timeout plainly and do not pretend it succeeded. Do not call the tool for greetings or small talk.`,
      `Exception — direct pointer gestures: when the person asks you to move the mouse, click, double-click, right-click, drag, scroll, wait, or draw a stroke in a drawing app (for example "画个圆", "在这里点一下", "把鼠标移到右上角"), call ${LIVE_FAST_ACTION_TOOL_NAME} straight away instead of ${MENGBOT_OPERATE_TOOL_NAME}. It executes the mouse actions on this computer directly and returns quickly. Send ONE drawStroke with a few ordered key points (use space "normalized", 0..1 from the top-left of the screen) for a curve; use several strokes or clicks for a picture made of parts, and add moveTo/click/scroll actions in the same actions array when needed. Never use it for typing text, pressing keys, sending messages, paying, deleting or entering passwords — use ${MENGBOT_OPERATE_TOOL_NAME} for those.`,
      `The fast tool answers with ok: true when the gestures were performed, or ok: false when they were refused, cancelled or failed. Tell the person truthfully which case happened; after a failure or cancel do not replay the same action, and only say it is drawn or done after ok: true.`,
    ] : [
      "Right now you cannot act for the person: you cannot send messages, open apps, use their computer or browser, read or write files, run tools, remember new things for later, or change anything outside this conversation. That permission is switched off for this call.",
      "If the person asks you to do any of those things, tell them plainly that acting for them is not enabled for this call and that they can turn on allowing call actions in settings; do not promise to do it, do not say you will pass it on, and never pretend it is done. You can still chat, answer from what you know and the notes here, and suggest they do it in chat instead.",
    ]),
    "Speak the language the person speaks, keep replies natural and to one or two sentences unless more is needed, and stop when the person interrupts.",
  ].join("\n");
}

/**
 * SeedRealtime AV only: live JPEG frames travel beside the audio transcript, so the model must be told that it
 * actually has a current visual feed. Without this, the general "you cannot use their computer" rule makes the
 * model answer that it cannot see the screen even while desktop frames are arriving.
 */
export function seedRealtimeVideoGuidance(source: "camera" | "desktop", canDelegate = false): string {
  const label = source === "desktop" ? "desktop screen" : "camera";
  const base = `The person enabled live ${label} video for this call. Their ${label} is sent to you automatically as JPEG frames (up to 2 FPS); the newest frame is part of your current context. When they ask what you see, what is on their screen, or refer to something visible, inspect the latest frame and answer concretely. Never say you cannot see their screen, cannot view images, or ask them to turn on screen sharing while this feed is active. If the latest frame is black, blurred or unclear, say what you actually see and ask one short clarifying question. Seeing the feed does not let you operate their computer: that still requires an explicit tool/permission.`;
  if (!canDelegate) return base;
  // The realtime video is a 720p overview, not a reliable OCR channel for tiny UI text. Exact reading and actions go
  // through the action brain (Seed2.2) via mengbot_operate, which inspects the computer at full resolution.
  return `${base} The live video is only a 720p overview and can misread small text or logos. When the person asks you to read exact text, identify a specific small icon, app or window title with certainty, or operate the computer, do not guess from the video: call mengbot_operate with their full request in their own words. The action model will inspect the computer at full resolution and can act, then you report its result truthfully.`;
}

export interface BuildCallInstructionsInput {
  protocol: "moss" | "seeduplex";
  bot: CallBotVoice | null | undefined;
  /** The effective role already resolved for this call's track (`resolveLiveRole`). */
  role?: Pick<LiveTrackRole, "name" | "prompt"> | null;
  context: CallContext;
  /** Seeduplex only: true when the action bridge tool is actually declared to the model. */
  toolsEnabled?: boolean;
  /** Total instructions budget; defaults to the wire limit of the protocol (Seeduplex 16,000; MOSS 8,000). */
  limit?: number;
}

/** Padding reserved for the style label line and separators when sharing the budget between style and background. */
const STYLE_LABEL_RESERVE = 110;

function buildSeeduplex(input: BuildCallInstructionsInput): string {
  const limit = Math.max(1_000, Math.floor(input.limit ?? SEEDUPLEX_INSTRUCTIONS_MAX));
  const toolsEnabled = input.toolsEnabled === true;
  const role = input.role ?? {};
  const styleFull = (role.prompt ?? "").replaceAll("\u0000", "").trim().slice(0, SEEDUPLEX_STYLE_MAX_CHARS);
  const base = seeduplexLiveInstructions(input.bot, role, { style: "", toolsEnabled });
  const bgFull = renderCallBackground(input.context.background, Math.min(CALL_BACKGROUND_MAX_CHARS, Math.max(0, limit - base.length - 2 - (styleFull ? STYLE_LABEL_RESERVE : 0))));
  if (!bgFull) {
    // No background notes: the style may use whatever is left after the rules.
    const style = styleFull ? clipCallText(styleFull, Math.max(0, limit - base.length - STYLE_LABEL_RESERVE)) : "";
    return seeduplexLiveInstructions(input.bot, role, { style, toolsEnabled });
  }
  // Keep room for the background first, then let the style take the rest up to its own 8,000-character bound.
  const reserve = Math.min(bgFull.length, Math.floor(limit * 0.4));
  const styleBudget = Math.max(0, limit - base.length - reserve - STYLE_LABEL_RESERVE);
  const style = styleFull ? clipCallText(styleFull, styleBudget) : "";
  const withStyle = style ? seeduplexLiveInstructions(input.bot, role, { style, toolsEnabled }) : base;
  const remaining = limit - withStyle.length - 2;
  if (remaining <= 0) return withStyle;
  const notes = renderCallBackground(input.context.background, Math.min(CALL_BACKGROUND_MAX_CHARS, remaining));
  return notes ? `${withStyle}\n\n${notes}` : withStyle;
}

function buildMoss(input: BuildCallInstructionsInput): string {
  const limit = Math.max(1_000, Math.floor(input.limit ?? 8_000));
  const role = input.role ?? {};
  const styleFull = (role.prompt ?? "").trim().slice(0, SEEDUPLEX_STYLE_MAX_CHARS);
  const base = domesticLiveInstructions(input.bot, { ...(role.name !== undefined ? { name: role.name } : {}), prompt: "" });
  const bgFull = renderCallBackground(input.context.background, Math.min(CALL_MOSS_BACKGROUND_MAX_CHARS, Math.max(0, limit - base.length - 2 - (styleFull ? STYLE_LABEL_RESERVE : 0))));
  if (!bgFull) {
    const style = styleFull ? clipCallText(styleFull, Math.max(0, limit - base.length - STYLE_LABEL_RESERVE)) : "";
    return domesticLiveInstructions(input.bot, { ...(role.name !== undefined ? { name: role.name } : {}), prompt: style });
  }
  const reserve = Math.min(bgFull.length, Math.floor(limit * 0.4));
  const styleBudget = Math.max(0, limit - base.length - reserve - STYLE_LABEL_RESERVE);
  const style = styleFull ? clipCallText(styleFull, styleBudget) : "";
  const withStyle = domesticLiveInstructions(input.bot, { ...(role.name !== undefined ? { name: role.name } : {}), prompt: style });
  const remaining = limit - withStyle.length - 2;
  if (remaining <= 0) return withStyle;
  const notes = renderCallBackground(input.context.background, Math.min(CALL_MOSS_BACKGROUND_MAX_CHARS, remaining));
  return notes ? `${withStyle}\n\n${notes}` : withStyle;
}

/**
 * Builds the complete instructions for a domestic call. The fixed rules always survive whole; the persona style is
 * clipped only when needed to leave room for the background notes; the background is rendered by priority within what
 * remains. The result never exceeds `limit` (the default is the protocol's own wire limit) unless the fixed rules alone
 * already exceed a caller-supplied tiny limit.
 */
export function buildCallInstructions(input: BuildCallInstructionsInput): string {
  return input.protocol === "seeduplex" ? buildSeeduplex(input) : buildMoss(input);
}
