// Live-call fast computer action DSL: one schema shared by the voice tool declaration, the server-side
// validator/executor and tests. It only describes pointer gestures and a few explicitly blocked input actions:
// there is no shell, no script, no file path, no URL and no free-form command anywhere in this language.
import { z } from "zod";

/** Tool name the Seeduplex voice model calls for structured, low-latency computer actions. */
export const LIVE_FAST_ACTION_TOOL_NAME = "mengbot_computer_action";

/** Hard limits: enforced again by the planner before a single input is sent. */
export const LIVE_FAST_MAX_ACTIONS = 24;
export const LIVE_FAST_MAX_POINTS_PER_ACTION = 256;
export const LIVE_FAST_MAX_TOTAL_POINTS = 1024;
export const LIVE_FAST_MAX_ACTION_DURATION_MS = 8_000;
export const LIVE_FAST_MAX_WAIT_MS = 5_000;
/** Whole tool call budget: every action in one call must fit in this many milliseconds. */
export const LIVE_FAST_MAX_TOTAL_MS = 15_000;
/** Whole tool call budget for pointer moves the planner emits; oversized plans are refused before any input is sent. */
export const LIVE_FAST_MAX_STEPS = 2_400;
/** Largest accepted pixel coordinate before the real screen size is known; the planner still clamps to the desktop. */
export const LIVE_FAST_MAX_PIXEL_COORD = 16_384;
export const LIVE_FAST_MIN_FREQUENCY_HZ = 60;
export const LIVE_FAST_MAX_FREQUENCY_HZ = 120;
export const LIVE_FAST_DEFAULT_FREQUENCY_HZ = 90;
export const LIVE_FAST_MIN_SPEED_PX_PER_SEC = 20;
export const LIVE_FAST_MAX_SPEED_PX_PER_SEC = 6_000;
export const LIVE_FAST_MAX_STEP_PX = 64;
export const LIVE_FAST_MIN_STEP_PX = 0.5;
export const LIVE_FAST_MAX_TEXT_CHARS = 300;

export const LIVE_FAST_COORDINATE_SPACES = ["pixel", "normalized"] as const;
export type LiveFastCoordinateSpace = (typeof LIVE_FAST_COORDINATE_SPACES)[number];
export const LIVE_FAST_BUTTONS = ["left", "right", "middle"] as const;
export type LiveFastButton = (typeof LIVE_FAST_BUTTONS)[number];
export const LIVE_FAST_SCROLL_DIRECTIONS = ["up", "down", "left", "right"] as const;
export type LiveFastScrollDirection = (typeof LIVE_FAST_SCROLL_DIRECTIONS)[number];
/** Keys/actions that are part of the DSL but never auto-executed by the fast lane (they need the normal bot path). */
export const LIVE_FAST_APPROVAL_TYPES = ["typeText", "pressKey"] as const;
export type LiveFastApprovalType = (typeof LIVE_FAST_APPROVAL_TYPES)[number];

const frequencySchema = z.number().int().min(LIVE_FAST_MIN_FREQUENCY_HZ).max(LIVE_FAST_MAX_FREQUENCY_HZ);
const speedSchema = z.number().finite().min(LIVE_FAST_MIN_SPEED_PX_PER_SEC).max(LIVE_FAST_MAX_SPEED_PX_PER_SEC);
const durationSchema = z.number().int().min(16).max(LIVE_FAST_MAX_ACTION_DURATION_MS);
const stepSchema = z.number().finite().min(LIVE_FAST_MIN_STEP_PX).max(LIVE_FAST_MAX_STEP_PX);
const spaceSchema = z.enum(LIVE_FAST_COORDINATE_SPACES);
const buttonSchema = z.enum(LIVE_FAST_BUTTONS);
const coordNumberSchema = z.number().finite();

const motionFields = {
  space: spaceSchema.optional(),
  durationMs: durationSchema.optional(),
  speedPxPerSec: speedSchema.optional(),
  frequencyHz: frequencySchema.optional(),
  maxStepPx: stepSchema.optional(),
};

const pointSchema = z.strictObject({
  x: coordNumberSchema,
  y: coordNumberSchema,
});

const moveToSchema = z.strictObject({
  type: z.literal("moveTo"),
  x: coordNumberSchema,
  y: coordNumberSchema,
  ...motionFields,
});

const clickSchema = z.strictObject({
  type: z.literal("click"),
  x: coordNumberSchema.optional(),
  y: coordNumberSchema.optional(),
  ...motionFields,
});

const doubleClickSchema = z.strictObject({
  type: z.literal("doubleClick"),
  x: coordNumberSchema.optional(),
  y: coordNumberSchema.optional(),
  ...motionFields,
});

const rightClickSchema = z.strictObject({
  type: z.literal("rightClick"),
  x: coordNumberSchema.optional(),
  y: coordNumberSchema.optional(),
  ...motionFields,
});

const dragPathSchema = z.strictObject({
  type: z.literal("dragPath"),
  points: z.array(pointSchema).min(2).max(LIVE_FAST_MAX_POINTS_PER_ACTION),
  button: buttonSchema.optional(),
  ...motionFields,
});

const drawStrokeSchema = z.strictObject({
  type: z.literal("drawStroke"),
  points: z.array(pointSchema).min(1).max(LIVE_FAST_MAX_POINTS_PER_ACTION),
  ...motionFields,
});

const scrollSchema = z.strictObject({
  type: z.literal("scroll"),
  direction: z.enum(LIVE_FAST_SCROLL_DIRECTIONS),
  amount: z.number().int().min(1).max(15).optional(),
  x: coordNumberSchema.optional(),
  y: coordNumberSchema.optional(),
  ...motionFields,
});

// The two input actions stay in the language so the model gets a clear, honest refusal from the fast lane and can
// switch to mengbot_operate, where the bot's normal permission/approval rules apply. They are never auto-executed here.
const typeTextSchema = z.strictObject({
  type: z.literal("typeText"),
  text: z.string().min(1).max(LIVE_FAST_MAX_TEXT_CHARS).refine((value) => !value.includes("\u0000"), "文字里不能包含控制字符"),
});

const pressKeySchema = z.strictObject({
  type: z.literal("pressKey"),
  key: z.string().regex(/^[A-Za-z0-9_+.-]{1,32}$/, "按键名称不合法"),
  modifiers: z.array(z.enum(["ctrl", "alt", "shift", "win", "meta"])).max(3).optional(),
});

const waitSchema = z.strictObject({
  type: z.literal("wait"),
  ms: z.number().int().min(1).max(LIVE_FAST_MAX_WAIT_MS),
});

export const liveFastActionSchema = z.discriminatedUnion("type", [
  moveToSchema,
  clickSchema,
  doubleClickSchema,
  rightClickSchema,
  dragPathSchema,
  drawStrokeSchema,
  scrollSchema,
  typeTextSchema,
  pressKeySchema,
  waitSchema,
]);

export type LiveFastAction = z.infer<typeof liveFastActionSchema>;
export type LiveFastMoveAction = Extract<LiveFastAction, { type: "moveTo" | "click" | "doubleClick" | "rightClick" }>;
export type LiveFastPathAction = Extract<LiveFastAction, { type: "dragPath" | "drawStroke" }>;
export type LiveFastScrollAction = Extract<LiveFastAction, { type: "scroll" }>;

/** One coordinate for an action whose "space" decides whether it is pixels or 0..1 of the primary desktop. */
function coordinateProblem(value: number, space: LiveFastCoordinateSpace): string | null {
  if (space === "normalized") {
    return value >= 0 && value <= 1 ? null : "归一化坐标必须在 0 到 1 之间";
  }
  return value >= 0 && value <= LIVE_FAST_MAX_PIXEL_COORD ? null : `像素坐标必须在 0 到 ${LIVE_FAST_MAX_PIXEL_COORD} 之间`;
}

/** Cross-field rules the per-field schema cannot express: coordinate ranges and total points. */
function checkActionProblems(action: LiveFastAction, index: number): Array<{ path: (string | number)[]; message: string }> {
  const problems: Array<{ path: (string | number)[]; message: string }> = [];
  const space = ("space" in action ? action.space : undefined) ?? "pixel";
  const check = (value: number, key: string, base: (string | number)[]) => {
    const problem = coordinateProblem(value, space);
    if (problem) problems.push({ path: ["actions", index, ...base, key], message: problem });
  };
  if (action.type === "moveTo") {
    check(action.x, "x", []);
    check(action.y, "y", []);
  } else if (action.type === "click" || action.type === "doubleClick" || action.type === "rightClick") {
    const hasX = action.x !== undefined;
    const hasY = action.y !== undefined;
    if (hasX !== hasY) {
      problems.push({ path: ["actions", index], message: `${action.type} 的 x 和 y 要么同时给出，要么都不给（在原地点击）` });
    }
    if (hasX && hasY) {
      check(action.x!, "x", []);
      check(action.y!, "y", []);
    }
  } else if (action.type === "dragPath" || action.type === "drawStroke") {
    action.points.forEach((point, pointIndex) => {
      check(point.x, "x", ["points", pointIndex]);
      check(point.y, "y", ["points", pointIndex]);
    });
  } else if (action.type === "scroll") {
    const hasX = action.x !== undefined;
    const hasY = action.y !== undefined;
    if (hasX !== hasY) {
      problems.push({ path: ["actions", index], message: "scroll 的 x 和 y 要么同时给出，要么都不给（在指针当前位置滚动）" });
    }
    if (hasX && hasY) {
      check(action.x!, "x", []);
      check(action.y!, "y", []);
    }
  }
  return problems;
}

export const liveFastActionRequestSchema = z
  .strictObject({
    actions: z.array(liveFastActionSchema).min(1).max(LIVE_FAST_MAX_ACTIONS),
  })
  .superRefine((request, ctx) => {
    let totalPoints = 0;
    request.actions.forEach((action, index) => {
      if (action.type === "dragPath" || action.type === "drawStroke") totalPoints += action.points.length;
      for (const problem of checkActionProblems(action, index)) {
        ctx.addIssue({ code: "custom", path: problem.path, message: problem.message });
      }
    });
    if (totalPoints > LIVE_FAST_MAX_TOTAL_POINTS) {
      ctx.addIssue({ code: "custom", path: ["actions"], message: `一次调用的轨迹点总数不能超过 ${LIVE_FAST_MAX_TOTAL_POINTS}` });
    }
  });

export type LiveFastActionRequest = z.infer<typeof liveFastActionRequestSchema>;

export type LiveFastParseErrorCode = "empty" | "too_large" | "invalid_json" | "invalid_actions";

export type ParsedLiveFastActionRequest =
  | { ok: true; request: LiveFastActionRequest }
  | { ok: false; code: LiveFastParseErrorCode; error: string };

/** Longest raw arguments string accepted from a vendor function-call event (characters). */
export const LIVE_FAST_ARGUMENTS_MAX_CHARS = 24_000;

/** First human-readable zod problem, without echoing the whole model payload. */
function firstIssueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "动作参数不符合格式";
  const where = issue.path.length ? `（${issue.path.join(".")}）` : "";
  return `${issue.message}${where}`;
}

/**
 * Parses and validates one mengbot_computer_action arguments value (raw JSON string from the vendor, or an already
 * parsed value in tests). Never throws: every malformed, oversized, out-of-range, unknown or injected field is refused
 * with {ok:false,code,error}. additionalProperties:false on every object means a stray "command"/"shell" key rejects
 * the whole call rather than being ignored.
 */
export function parseLiveFastActionRequest(raw: unknown): ParsedLiveFastActionRequest {
  let value: unknown = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return { ok: false, code: "empty", error: "没有收到电脑动作参数（arguments 为空）。" };
    if (text.length > LIVE_FAST_ARGUMENTS_MAX_CHARS) return { ok: false, code: "too_large", error: "这次动作描述太长，无法执行。" };
    try {
      value = JSON.parse(text);
    } catch {
      return { ok: false, code: "invalid_json", error: "电脑动作参数不是合法的 JSON。" };
    }
  } else if (raw === undefined || raw === null) {
    return { ok: false, code: "empty", error: "没有收到电脑动作参数（arguments 为空）。" };
  }
  const result = liveFastActionRequestSchema.safeParse(value);
  if (!result.success) return { ok: false, code: "invalid_actions", error: firstIssueMessage(result.error) };
  return { ok: true, request: result.data };
}

export type LiveFastPolicyResult =
  | { ok: true; blockedTypes: [] }
  | { ok: false; code: "approval_required"; blockedTypes: LiveFastApprovalType[]; error: string };

/**
 * Fast-lane policy: a whole call is refused atomically when it contains an input action. Password/secret text,
 * destructive keys (Delete, Ctrl+A then typing over a document), sending or paying all arrive through these two
 * actions, so the fast lane never types or presses keys on its own; the model is told to use mengbot_operate and the
 * bot's normal approval path instead. Pointer gestures (including clicks) run under the call's allowCallActions switch.
 */
export function fastLanePolicy(actions: readonly LiveFastAction[]): LiveFastPolicyResult {
  const blockedTypes = [...new Set(actions.map((action) => action.type).filter((type): type is LiveFastApprovalType => type === "typeText" || type === "pressKey"))];
  if (!blockedTypes.length) return { ok: true, blockedTypes: [] };
  const what = blockedTypes.map((type) => (type === "typeText" ? "输入文字" : "按键")).join("、");
  return {
    ok: false,
    code: "approval_required",
    blockedTypes,
    error: `这次动作包含${what}，可能涉及密码、删除、发送或支付，不在快通道自动执行。请改用 mengbot_operate 交给机器人本体按现有审批流程处理；快通道没有执行这次调用里的任何动作。`,
  };
}
