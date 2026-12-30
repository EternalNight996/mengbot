// One GUI turn: drive the running DeepSeek Harness desktop window through cua-driver and read the final answer back.
//
// The recipe is deliberately conservative:
//   1. find the visible DeepSeek Harness window (pid name + title suffix),
//   2. click “添加工作区” and choose a fresh, empty folder created for this turn through the native folder dialog,
//   3. wait until DSH lists that new workspace and opens its verified blank new conversation (never send into an old one),
//   4. type the prompt (background first; retry once with foreground only when cua-driver says so),
//   4. read the composer value back and refuse to send unless it matches exactly,
//   5. click the enabled “发送消息” button (never Enter),
//   6. poll the main area until the final answer is shown and “已完成” with no “停止生成”, then return the answer text.
// Any login / authorization / security dialog stops the turn untouched. Timeouts never resend the prompt.
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createCuaCli, discoverHarnessWindow, readWindowSnapshot, resolveCuaDriverPath, type CuaClient } from "./cua-cli.ts";
import {
  composerDraftText, detectBlockingPrompt, enabledSendButton, extractAssistantAnswer, GUI_COMPOSER_BLANK_PREFIX, hasWorkspaceRow, isBlankHarnessTitle,
  isBlankNewConversation, isHarnessWindowTitle, mainComposer, nativeFolderPicker, normalizeGuiText, readTurnState, visibleAddWorkspaceButton, type WindowSnapshot,
} from "./snapshot.ts";

export type GuiTurnErrorCode =
  | "driver_missing" | "driver_unavailable" | "window_not_found" | "window_changed"
  | "blocked" | "window_in_use" | "new_conversation_unavailable" | "new_conversation_failed"
  | "workspace_failed" | "input_failed" | "input_mismatch" | "send_unavailable" | "send_unconfirmed"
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
  "new_conversation_unavailable", "new_conversation_failed", "workspace_failed", "input_failed", "input_mismatch",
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
  /** Parent directory for the fresh empty workspace folder created for this turn. */
  workspaceRoot?: string;
  /** Test seam: deterministic leaf folder name. Production leaves it absent and gets a timestamp+nonce name. */
  workspaceName?: string;
  /** Test seam: defaults to mkdir recursive on workspacePath. */
  createWorkspaceDirectory?: (workspacePath: string) => Promise<void>;
  workspaceTimeoutMs?: number;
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
  const workspaceTimeoutMs = options.workspaceTimeoutMs ?? 30_000;
  const newConversationTimeoutMs = options.newConversationTimeoutMs ?? 60_000;
  const deliveryTimeoutMs = options.deliveryTimeoutMs ?? 10_000;
  const pollIntervalMs = options.pollIntervalMs ?? 400;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? abortableSleep;
  const signal = options.signal;
  const session = options.session ?? "mengbot-dsh-gui";
  throwIfAborted(signal);
  const startedAt = now();
  const deadline = startedAt + timeoutMs;
  const configuredWorkspaceRoot = options.workspaceRoot?.trim() || process.env.MENGBOT_DSH_GUI_WORKSPACE_ROOT?.trim()
    || join(homedir(), ".mengbot", "dsh-gui-workspaces");
  const workspaceName = options.workspaceName ?? `mengbot-${new Date(now()).toISOString().replace(/[^0-9TZ]/g, "")}-${randomBytes(3).toString("hex")}`;
  if (!workspaceName || workspaceName === "." || workspaceName === ".." || basename(workspaceName) !== workspaceName) {
    throw new GuiTurnError("workspace_failed", "新工作区名称无效。", { stage: "workspace" });
  }
  const workspacePath = join(resolve(configuredWorkspaceRoot), workspaceName);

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

    // 1. The initial snapshot is only read. An existing conversation may hold a person's draft (or a leftover from an older
    // driver); adding a separate workspace does not touch it, and nothing is typed until the new workspace is verified blank.
    let current = await snap("discover");
    assertUnblocked(current, "discover");
    const addWorkspace = visibleAddWorkspaceButton(current);
    if (!addWorkspace?.element_token) {
      throw new GuiTurnError("workspace_failed", "找不到可见的「添加工作区」按钮，无法先创建新工作区。已停止，未向任何会话输入。", { stage: "workspace" });
    }
    try {
      if (options.createWorkspaceDirectory) await options.createWorkspaceDirectory(workspacePath);
      else await mkdir(workspacePath, { recursive: true });
    } catch (error) {
      throw new GuiTurnError("workspace_failed", `无法为新工作区创建目录：${error instanceof Error ? error.message : String(error)}`, { stage: "workspace" });
    }
    await performAction(client, "click", { pid, window_id: windowId, element_token: addWorkspace.element_token, session }, signal, "workspace");

    // 2. DSH opens the native Select Folder dialog for 添加工作区. Point it at our new empty folder, verify the path it shows, then confirm.
    const pickerDeadline = Math.min(deadline, now() + workspaceTimeoutMs);
    let picker = nativeFolderPicker(current);
    for (;;) {
      current = await snap("workspace-picker");
      picker = nativeFolderPicker(current);
      if (picker) break;
      if (now() > pickerDeadline) {
        throw new GuiTurnError("workspace_failed", "点击「添加工作区」后没有出现系统「选择文件夹」窗口，已停止，未向任何会话输入。", { stage: "workspace-picker" });
      }
      await sleep(pollIntervalMs, signal);
      throwIfAborted(signal);
    }
    await performAction(client, "set_value", { pid, window_id: windowId, element_token: picker.edit.element_token, value: workspacePath, session }, signal, "workspace-path");
    current = await snap("workspace-verify-path");
    picker = nativeFolderPicker(current);
    if (!picker || normalizeGuiText(picker.edit.value) !== workspacePath) {
      throw new GuiTurnError("workspace_failed", `系统文件夹选择框没有接受新工作区路径「${workspacePath}」，未确认选择，未向任何会话输入。`, { stage: "workspace-path" });
    }
    await performAction(client, "click", { pid, window_id: windowId, element_token: picker.confirm.element_token, session }, signal, "workspace-confirm");

    // 3. DSH creates the workspace and opens a fresh blank session inside it. Require both the sidebar row and the blank-state composer; an old conversation is never accepted as a fallback.
    const blankDeadline = Math.min(deadline, now() + newConversationTimeoutMs);
    for (;;) {
      current = await snap("workspace-ready");
      if (!nativeFolderPicker(current)) assertUnblocked(current, "workspace-ready");
      if (!nativeFolderPicker(current) && hasWorkspaceRow(current, workspaceName) && isBlankNewConversation(current)) break;
      const draftComposer = mainComposer(current);
      if (!nativeFolderPicker(current) && hasWorkspaceRow(current, workspaceName) && isBlankHarnessTitle(current.window_title)
        && draftComposer && typeof draftComposer.label === "string" && draftComposer.label.startsWith(GUI_COMPOSER_BLANK_PREFIX) && composerDraftText(current).length > 0) {
        throw new GuiTurnError("window_in_use", "新建的工作区会话里已经有人开始输入（DeepSeek 桌面端正在被使用），已停止；没有覆盖草稿，也没有发送。", { stage: "workspace-ready" });
      }
      if (now() > blankDeadline) {
        throw new GuiTurnError("workspace_failed", `已选择新工作区「${workspaceName}」，但没有等到它的空白新会话；不会退而输入到旧会话。`, { stage: "workspace-ready" });
      }
      await sleep(pollIntervalMs, signal);
      throwIfAborted(signal);
    }

    // 4. Type into the main composer. Background first; one foreground retry only on the driver's structured escalation.
    let composer = mainComposer(current);
    if (!composer?.element_token) throw new GuiTurnError("input_failed", "空白会话里找不到主输入框。", { stage: "type" });
    await performAction(client, "type_text", { pid, window_id: windowId, element_token: composer.element_token, text: prompt, session }, signal, "type");

    // 5. Read the composer back before sending. A mismatch stops here and never sends or types again.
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

    // 6. Click the enabled send button. There is no automatic resend anywhere after this point.
    const send = enabledSendButton(current);
    if (!send?.element_token) throw new GuiTurnError("send_unavailable", "输入框已有内容，但「发送消息」按钮未启用。", { stage: "send" });
    await performAction(client, "click", { pid, window_id: windowId, element_token: send.element_token, session }, signal, "send");

    // 7. Poll until the final answer is visible, the status bar reads 已完成, and no stop button remains.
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
