// The live-call fast action tool: its Seeduplex function definition plus the thin handler that validates raw vendor
// arguments and runs them through the fast executor without creating a bot turn. Kept separate from the generic
// mengbot_operate bridge so that tool's behaviour, permissions and approvals are untouched.
import {
  LIVE_FAST_ACTION_TOOL_NAME, LIVE_FAST_MAX_ACTIONS, LIVE_FAST_MAX_ACTION_DURATION_MS, LIVE_FAST_MAX_POINTS_PER_ACTION,
  LIVE_FAST_MAX_TEXT_CHARS, LIVE_FAST_MAX_WAIT_MS, parseLiveFastActionRequest,
} from "../../shared/live-fast-actions.ts";
import {
  createLiveFastActionHandler, type LiveFastActionDeps, type LiveFastActionHandler, type LiveFastOutcomeCode,
} from "./live-fast-actions.ts";

export interface LiveFastToolResult {
  callId: string;
  ok: boolean;
  /** Why the gesture ended this way (done/cancelled/timeout/failed/approval_required/…); drives the UI task terminal phase. */
  code?: LiveFastOutcomeCode;
  /** Result (ok) or honest error/cancel/approval text returned to the voice model as a role:"tool" item. */
  text: string;
}

export interface LiveFastTool {
  readonly definition: typeof MENGBOT_COMPUTER_ACTION_TOOL;
  run(input: { callId: string; rawArguments: string; allowed: boolean; signal?: AbortSignal }): Promise<LiveFastToolResult>;
}

const ACTION_TYPE_DESCRIPTIONS: Record<string, string> = {
  moveTo: "移动指针到 x,y",
  click: "在 x,y 单击左键；省略 x,y 表示在指针当前位置点击",
  doubleClick: "在 x,y 双击左键；省略 x,y 表示在指针当前位置双击",
  rightClick: "在 x,y 单击右键；省略 x,y 表示在指针当前位置右键",
  dragPath: "按住鼠标（默认左键，可设 button）从 points[0] 平滑拖到最后一个点再松开；至少 2 个点",
  drawStroke: "按住左键沿 points 平滑画一笔后松开（用于画图/签名/白板）；1 个点是点一下，2 个点是直线，3 个点以上是穿过所有点的平滑曲线",
  scroll: "滚动鼠标滚轮：direction 为 up/down/left/right，amount 为刻度数（默认 3，最大 15）；给 x,y 时先移过去再滚",
  typeText: "【快通道不执行】输入文字，需改用 mengbot_operate 走机器人本体的审批",
  pressKey: "【快通道不执行】按键或快捷键，需改用 mengbot_operate 走机器人本体的审批",
  wait: "原地等待 ms 毫秒（1-5000）",
};

/**
 * Standard JSON Schema function definition for Seeduplex session.create. Every action shares one flat object shape
 * (required: ["type"], additionalProperties: false); per-type required fields are enforced by the server-side zod
 * schema, so the vendor sees a plain schema it already accepts while an injected/unknown field is refused.
 */
export const MENGBOT_COMPUTER_ACTION_TOOL = {
  type: "function" as const,
  name: LIVE_FAST_ACTION_TOOL_NAME,
  description: [
    "在本机直接执行鼠标动作和绘制轨迹的快通道：不经过机器人整轮思考，调用后立即在电脑上执行，适合用户要求移动/点击/双击/右键/拖动/画图软件里画一笔/滚动/等待。",
    "参数 actions 是一次要连续执行的完整动作数组（1-" + String(LIVE_FAST_MAX_ACTIONS) + " 个），按顺序执行。",
    "坐标用 space 指定：normalized 时 x、y 是 0 到 1 的相对位置（0,0 是主屏幕左上角，1,1 是右下角，适合不知道分辨率时）；pixel 时是主屏幕物理像素。省略 space 默认 pixel。",
    "drawStroke / dragPath 用 points 给出按顺序经过的关键点：2 个点是直线，3 个点以上会自动平滑成穿过所有点的曲线。画一条曲线只需一个 drawStroke 加 3-12 个关键点，不要拆成许多小动作。",
    "可选时长：durationMs 毫秒（16-" + String(LIVE_FAST_MAX_ACTION_DURATION_MS) + "）直接指定动作耗时；省略时按 speedPxPerSec（像素/秒）和 maxStepPx（最大步长像素）自动；frequencyHz 为 60-120（默认 90）。",
    "typeText 和 pressKey 不在快通道执行（可能涉及密码、删除、发送、支付），需要输入文字或按键时请改用 mengbot_operate。不要用本工具做发消息、支付、删除、输入密码等危险操作。",
    "工具返回 JSON：{ok:true,result} 表示已在本机完成，请用一句话自然告知用户；{ok:false,error} 表示失败、取消、超时或需审批，必须如实告知，不要声称已完成，也不要重放同一动作。",
  ].join(""),
  parameters: {
    type: "object",
    properties: {
      actions: {
        type: "array",
        minItems: 1,
        maxItems: LIVE_FAST_MAX_ACTIONS,
        description: "按顺序执行的动作列表。每个动作是一个对象，type 必填：" + Object.entries(ACTION_TYPE_DESCRIPTIONS).map(([type, text]) => type + "=" + text).join("；"),
        items: {
          type: "object",
          required: ["type"],
          additionalProperties: false,
          properties: {
            type: { type: "string", enum: Object.keys(ACTION_TYPE_DESCRIPTIONS), description: "动作类型。" },
            space: { type: "string", enum: ["pixel", "normalized"], description: "坐标空间；normalized 为 0-1 相对主屏幕坐标，pixel 为主屏幕物理像素。默认 pixel。" },
            x: { type: "number", description: "目标 X 坐标（moveTo/click/doubleClick/rightClick/scroll 可选）。" },
            y: { type: "number", description: "目标 Y 坐标（同上）。" },
            points: {
              type: "array", minItems: 1, maxItems: LIVE_FAST_MAX_POINTS_PER_ACTION,
              description: "drawStroke/dragPath 按顺序经过的轨迹点。",
              items: { type: "object", required: ["x", "y"], additionalProperties: false, properties: { x: { type: "number" }, y: { type: "number" } } },
            },
            button: { type: "string", enum: ["left", "right", "middle"], description: "dragPath 按住的鼠标键，默认 left。" },
            direction: { type: "string", enum: ["up", "down", "left", "right"], description: "scroll 方向。" },
            amount: { type: "integer", minimum: 1, maximum: 15, description: "scroll 滚轮刻度数，默认 3。" },
            durationMs: { type: "integer", minimum: 16, maximum: LIVE_FAST_MAX_ACTION_DURATION_MS, description: "这次移动/轨迹的时长（毫秒）。" },
            speedPxPerSec: { type: "number", minimum: 20, maximum: 6000, description: "省略 durationMs 时的移动速度（像素/秒）。" },
            frequencyHz: { type: "integer", minimum: 60, maximum: 120, description: "轨迹采样频率，默认 90 Hz。" },
            maxStepPx: { type: "number", minimum: 0.5, maximum: 64, description: "相邻采样点的最大间距（像素），用于限制步长。" },
            text: { type: "string", maxLength: LIVE_FAST_MAX_TEXT_CHARS, description: "typeText 要输入的文字（快通道会拒绝，请改用 mengbot_operate）。" },
            key: { type: "string", description: "pressKey 的按键名，例如 Enter、Esc（快通道会拒绝，请改用 mengbot_operate）。" },
            modifiers: { type: "array", items: { type: "string", enum: ["ctrl", "alt", "shift", "win", "meta"] }, maxItems: 3, description: "pressKey 的修饰键。" },
            ms: { type: "integer", minimum: 1, maximum: LIVE_FAST_MAX_WAIT_MS, description: "wait 的毫秒数。" },
          },
        },
      },
    },
    required: ["actions"],
    additionalProperties: false,
  },
} as const;

/**
 * Builds the fast tool handler. options.handler replaces the executor (tests can observe exact call order without any
 * OS input); otherwise options.transport/now/sleep configure createLiveFastActionHandler.
 */
export function createLiveFastTool(options: LiveFastActionDeps & { handler?: LiveFastActionHandler } = {}): LiveFastTool {
  const run = options.handler ?? createLiveFastActionHandler(options);
  return {
    definition: MENGBOT_COMPUTER_ACTION_TOOL,
    async run({ callId, rawArguments, allowed, signal }): Promise<LiveFastToolResult> {
      const parsed = parseLiveFastActionRequest(rawArguments);
      if (!parsed.ok) return { callId, ok: false, code: "invalid", text: `电脑动作参数无效：${parsed.error} 没有执行任何动作。` };
      const outcome = await run({ request: parsed.request, callId, allowed, ...(signal ? { signal } : {}) });
      return { callId, ok: outcome.ok, code: outcome.code, text: outcome.text };
    },
  };
}
