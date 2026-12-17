// One GUI turn: drive the running DeepSeek Harness desktop window through cua-driver and read the final answer back.
//
// The recipe is deliberately conservative:
//   1. find the visible DeepSeek Harness window (pid name + title suffix),
//   2. click its visible “新建会话” and wait for a verified blank new conversation (never send into an old one),
//   3. type the prompt (background first; retry once with foreground only when cua-driver says so),
//   4. read the composer value back and refuse to send unless it matches exactly,
//   5. click the enabled “发送消息” button (never Enter),
//   6. poll the main area until the final answer is shown and “已完成” with no “停止生成”, then return the answer text.
// Any login / authorization / security dialog stops the turn untouched. Timeouts never resend the prompt.
import { createCuaCli, discoverHarnessWindow, readWindowSnapshot, resolveCuaDriverPath, type CuaClient } from "./cua-cli.ts";
import {
  composerDraftText, detectBlockingPrompt, enabledSendButton, extractAssistantAnswer, GUI_COMPOSER_BLANK_PREFIX, isBlankHarnessTitle, isBlankNewConversation, isHarnessWindowTitle,
  mainComposer, normalizeGuiText, readTurnState, visibleNewConversationButton, type WindowSnapshot,
} from "./snapshot.ts";

export type GuiTurnErrorCode =
  | "driver_missing" | "driver_unavailable" | "window_not_found" | "window_changed"
  | "blocked" | "window_in_use" | "new_conversation_unavailable" | "new_conversation_failed"
  | "input_failed" | "input_mismatch" | "send_unavailable" | "send_unconfirmed"
  | "task_failed" | "timeout" | "protocol" | "empty_prompt" | "aborted" | "driver_error";

export class GuiTurnError extends Error {
  readonly code: GuiTurnErrorCode;
  readonly stage: string | undefined;
  readonly detail: string | undefined;

  constructor(code: GuiTurnErrorCode, message: string, options: { stage?: string; detail?: string; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "GuiTurnError";
    this.code = code;
    this.stage = options.stage;
    this.detail = options.detail;
  }
}

const KNOWN_CODES: readonly GuiTurnErrorCode[] = [
  "driver_missing", "driver_unavailable", "window_not_found", "window_changed", "blocked", "window_in_use",
  "new_conversation_unavailable", "new_conversation_failed", "input_failed", "input_mismatch",
  "send_unavailable", "send_unconfirmed", "task_failed", "timeout", "protocol", "empty_prompt", "aborted", "driver_error",
];

function asGuiTurnError(error: unknown, stage: string): GuiTurnError {
  if (error instanceof GuiTurnError) return error;
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (typeof code === "string" && (KNOWN_CODES as readonly string[]).includes(code)) {
    return new GuiTurnError(code as GuiTurnErrorCode, message, { stage, cause: error });
  }
  return new GuiTurnError("driver_error", message, { stage, cause: error });
}

export function abortError(): GuiTurnError {
  return new GuiTurnError("aborted", "deepseek 桌面端 回合已停止等待。");
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Text typed into the GUI composer is one line: cua-driver types characters, and a newline/tab could be taken as
 * Enter/Tab rather than text. Line breaks and tabs become single spaces; the read-back check compares this exact text.
 */
export function prepareGuiPrompt(text: string): string {
  const cleaned = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ")
    // eslint-disable-next-line no-control-regex -- control characters cannot be typed as prompt text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").replace(/[ \t]*\n[ \t]*/g, " ").replace(/[ \t]+/g, " ").trim();
  if (!cleaned) throw new GuiTurnError("empty_prompt", "没有可发送给 deepseek 桌面端 的文本内容。");
  return cleaned;
}

interface ActionAnswer { code?: unknown; escalation?: { recommended?: unknown }; suggestion?: unknown; isError?: unknown; message?: unknown; error?: unknown; [key: string]: unknown }

/** One cua-driver action: background first, foreground only when the driver itself asks for that escalation. */
async function performAction(client: CuaClient, tool: string, args: Record<string, unknown>, signal: AbortSignal | undefined, stage: string): Promise<void> {
  throwIfAborted(signal);
  let answer: ActionAnswer;
  try {
    answer = await client.call<ActionAnswer>(tool, args);
  } catch (error) {
    throw asGuiTurnError(error, stage);
  }
  throwIfAborted(signal);
  if (answer && answer.code === "background_unavailable") {
    if (answer.escalation?.recommended !== "foreground") {
      throw new GuiTurnError("input_failed", `${tool} 后台输入不可用，且 cua-driver 未建议 foreground。`, { stage });
    }
    try {
      answer = await client.call<ActionAnswer>(tool, { ...args, delivery_mode: "foreground" });
    } catch (error) {
      throw asGuiTurnError(error, stage);
    }
    throwIfAborted(signal);
  }
  if (!answer || typeof answer !== "object") throw new GuiTurnError("protocol", `cua-driver ${tool} 没有返回动作结果。`, { stage });
  if (answer.code !== undefined || answer.isError === true) {
    const reason = typeof answer.code === "string" ? answer.code : typeof answer.message === "string" ? answer.message : typeof answer.error === "string" ? answer.error : "unknown";
    const hint = typeof answer.suggestion === "string" ? `（${answer.suggestion}）` : "";
    throw new GuiTurnError("input_failed", `cua-driver ${tool} 失败：${reason}${hint}`, { stage });
  }
}

export interface GuiTurnOptions {
  /** The message text to type into the desktop app. MengBot system prompts and tools are not forwarded. */
  prompt: string;
  timeoutMs?: number;
  /** Explicit cua-driver.exe path; absent resolves the bundled copy. */
  driverPath?: string;
  signal?: AbortSignal;
  /** Test seam: a fake cua-driver client returning recorded snapshots. */
  client?: CuaClient;
  processNameOf?: (pid: number) => Promise<string | null>;
  session?: string;
  newConversationTimeoutMs?: number;
  deliveryTimeoutMs?: number;
  pollIntervalMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

export interface GuiTurnResult {
  text: string;
  pid: number;
  windowId: number;
  title: string;
  sawGenerating: boolean;
  polls: number;
}

/** Run one complete GUI turn and return the final answer text read from the desktop window. */
export async function runGuiTurn(options: GuiTurnOptions): Promise<GuiTurnResult> {
  const prompt = prepareGuiPrompt(options.prompt);
  const timeoutMs = options.timeoutMs ?? 180_000;
  const newConversationTimeoutMs = options.newConversationTimeoutMs ?? 10_000;
  const deliveryTimeoutMs = options.deliveryTimeoutMs ?? 10_000;
  const pollIntervalMs = options.pollIntervalMs ?? 400;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? abortableSleep;
  const signal = options.signal;
  const session = options.session ?? "mengbot-dsh-gui";
  throwIfAborted(signal);
  const startedAt = now();
  const deadline = startedAt + timeoutMs;

  let ownedClient: ReturnType<typeof createCuaCli> | null = null;
  let client: CuaClient;
  if (options.client) {
    client = options.client;
  } else {
    const driverPath = resolveCuaDriverPath({ explicit: options.driverPath });
    if (!driverPath) {
      throw new GuiTurnError("driver_missing", "未找到随应用提供的 cua-driver.exe，无法驱动 deepseek 桌面端。");
    }
    ownedClient = createCuaCli({ driverPath });
    client = ownedClient;
  }

  try {
    try {
      await client.ensureDaemon?.();
      // cua-driver forgets an idle public session label; revive ours so the first snapshot is not rejected.
      if (ownedClient) await ownedClient.call("start_session", { session });
    } catch (error) {
      throw asGuiTurnError(error, "daemon");
    }
    throwIfAborted(signal);

    let window: Awaited<ReturnType<typeof discoverHarnessWindow>>;
    try {
      window = await discoverHarnessWindow(client, options.processNameOf ? { processNameOf: options.processNameOf } : {});
    } catch (error) {
      throw asGuiTurnError(error, "discover");
    }
    const pid = window.pid;
    const windowId = window.window_id;

    const snap = async (stage: string): Promise<WindowSnapshot> => {
      throwIfAborted(signal);
      let snapshot: WindowSnapshot;
      try {
        snapshot = await readWindowSnapshot(client, pid, windowId, session);
      } catch (error) {
        throw asGuiTurnError(error, stage);
      }
      throwIfAborted(signal);
      if (typeof snapshot.window_title === "string" && snapshot.window_title.trim() && !isHarnessWindowTitle(snapshot.window_title)) {
        throw new GuiTurnError("window_changed", `目标窗口标题已不是 DeepSeek Harness：${snapshot.window_title}`, { stage });
      }
      return snapshot;
    };
    const assertUnblocked = (snapshot: WindowSnapshot, stage: string): void => {
      const blocking = detectBlockingPrompt(snapshot);
      if (blocking) throw new GuiTurnError("blocked", `检测到登录/授权/安全弹窗「${blocking}」，已中止，未继续操作。`, { stage, detail: blocking });
    };

    // 1. The initial snapshot is only used to locate the visible “新建会话” button; it is never typed into.
    let current = await snap("discover");
    assertUnblocked(current, "discover");
    // A person may be typing in the app right now. Their draft is theirs: never click away, overwrite or send over it.
    if (composerDraftText(current).length > 0) {
      throw new GuiTurnError("window_in_use", "DeepSeek 桌面端正在被使用（输入框里有未发送的文字），已停止；不会抢占窗口、覆盖草稿或发送。请等桌面端空闲后再试。", { stage: "discover" });
    }
    const newButton = visibleNewConversationButton(current);
    if (!newButton?.element_token) {
      throw new GuiTurnError("new_conversation_unavailable", "找不到可见的「新建会话」按钮，无法安全地开始新会话。", { stage: "new-conversation" });
    }
    await performAction(client, "click", { pid, window_id: windowId, element_token: newButton.element_token, session }, signal, "new-conversation");

    // 2. Wait for a verified blank new conversation. An old conversation (its title or chat composer) is never accepted.
    const blankDeadline = Math.min(deadline, now() + newConversationTimeoutMs);
    for (;;) {
      current = await snap("new-conversation");
      assertUnblocked(current, "new-conversation");
      if (isBlankNewConversation(current)) break;
      // Someone started typing into the brand-new conversation before us: stop at once and leave their words untouched.
      const draftComposer = mainComposer(current);
      if (isBlankHarnessTitle(current.window_title) && draftComposer && typeof draftComposer.label === "string"
        && draftComposer.label.startsWith(GUI_COMPOSER_BLANK_PREFIX) && composerDraftText(current).length > 0) {
        throw new GuiTurnError("window_in_use", "新建的会话里已经有人开始输入（DeepSeek 桌面端正在被使用），已停止；没有覆盖草稿，也没有发送。", { stage: "new-conversation" });
      }
      if (now() > blankDeadline) {
        throw new GuiTurnError("new_conversation_failed", "点击「新建会话」后没有进入空白新会话；为避免把旧会话当新会话发送，已停止。", { stage: "new-conversation" });
      }
      await sleep(pollIntervalMs, signal);
      throwIfAborted(signal);
    }

    // 3. Type into the main composer. Background first; one foreground retry only on the driver's structured escalation.
    let composer = mainComposer(current);
    if (!composer?.element_token) throw new GuiTurnError("input_failed", "空白会话里找不到主输入框。", { stage: "type" });
    await performAction(client, "type_text", { pid, window_id: windowId, element_token: composer.element_token, text: prompt, session }, signal, "type");

    // 4. Read the composer back before sending. A mismatch stops here and never sends or types again.
    current = await snap("type-verify");
    assertUnblocked(current, "type-verify");
    if (!isBlankHarnessTitle(current.window_title)) {
      throw new GuiTurnError("input_mismatch", "输入后窗口不再处于新建的空白会话，未发送。", { stage: "type-verify" });
    }
    composer = mainComposer(current);
    const readBack = normalizeGuiText(composer?.value);
    if (readBack !== prompt) {
      throw new GuiTurnError("input_mismatch", `输入框回读不一致（期望 ${prompt.length} 字符，实际 ${readBack.length} 字符），未发送。`, { stage: "type-verify" });
    }

    // 5. Click the enabled send button. There is no automatic resend anywhere after this point.
    const send = enabledSendButton(current);
    if (!send?.element_token) throw new GuiTurnError("send_unavailable", "输入框已有内容，但「发送消息」按钮未启用。", { stage: "send" });
    await performAction(client, "click", { pid, window_id: windowId, element_token: send.element_token, session }, signal, "send");

    // 6. Poll until the final answer is visible, the status bar reads 已完成, and no stop button remains.
    current = await snap("sent");
    const deliveryDeadline = Math.min(deadline, now() + deliveryTimeoutMs);
    let sawGenerating = false;
    let polls = 0;
    for (;;) {
      throwIfAborted(signal);
      const reading = readTurnState(current, prompt);
      if (reading.blocking) {
        throw new GuiTurnError("blocked", `检测到登录/授权/安全弹窗「${reading.blocking}」，已中止，未继续操作。`, { stage: "wait", detail: reading.blocking });
      }
      if (reading.failed) throw new GuiTurnError("task_failed", "deepseek 桌面端 报告「运行出错」。", { stage: "wait" });
      if (reading.generating) sawGenerating = true;
      const delivered = reading.userShown || reading.titleChanged || reading.generating || reading.done;
      if (!delivered && now() > deliveryDeadline) {
        throw new GuiTurnError("send_unconfirmed", "点击「发送消息」后无法确认消息已送达（没有用户气泡、标题变化或生成状态）；为避免重复发送，已停止。", { stage: "send-confirm" });
      }
      if (reading.userShown && reading.done && !reading.generating && reading.answer) {
        return { text: reading.answer, pid, windowId, title: String(current.window_title ?? ""), sawGenerating, polls };
      }
      if (now() > deadline) {
        const why = reading.done
          ? "deepseek 桌面端 显示已完成，但未能读回最终回答文本"
          : sawGenerating ? "等待 deepseek 桌面端 完成回答超时" : "等待 deepseek 桌面端 响应超时";
        throw new GuiTurnError("timeout", `${why}（${timeoutMs}ms）。已停止等待，未自动重发。`, { stage: "wait" });
      }
      await sleep(pollIntervalMs, signal);
      throwIfAborted(signal);
      current = await snap("wait");
      polls += 1;
    }
  } finally {
    if (ownedClient) { try { await ownedClient.dispose(); } catch { /* best effort */ } }
  }
}

export { extractAssistantAnswer };
