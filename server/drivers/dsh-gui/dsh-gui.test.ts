// Unit tests for the deepseek 桌面端 GUI engine: pure snapshot reading plus a scripted fake cua-driver client.
// No real DeepSeek Harness window is touched; every snapshot comes from fixtures modelled on the recorded probe output.
import { describe, expect, it } from "vitest";

import {
  composerDraftText, CuaCliError, DSH_GUI_DRIVER_KIND, DSH_GUI_DISPLAY_NAME, DshGuiDriver, GuiTurnError, createCuaCli, detectBlockingPrompt, enabledSendButton,
  extractAssistantAnswer, hasWorkspaceRow, isBlankNewConversation, isGenerating, isHarnessProcessName, mainComposer, nativeFolderPicker, parseCuaOutput,
  prepareGuiPrompt, readTurnState, resolveCuaDriverPath, runGuiTurn, statusDone, visibleAddWorkspaceButton, visibleNewConversationButton,
  type CuaClient, type CuaWindowRecord, type WindowSnapshot,
} from "./index.ts";
import {
  FIXTURE_ANSWER, FIXTURE_PID, FIXTURE_PROMPT, FIXTURE_WINDOW_ID, FIXTURE_WORKSPACE_NAME, blankSnapshot, finalSnapshot, folderPickerSnapshot,
  generatingSnapshot, oldRunningSnapshot, typedSnapshot, withExtraElement, workspaceReadySnapshot,
} from "./fixtures.ts";
import { join } from "node:path";
import { CLIENT_DRIVER_KINDS, CLIENT_DISPLAY_NAMES, isWiredClientKind } from "../../../shared/client-employee.ts";
import { clientExecutionOf } from "../../../shared/client-execution.ts";

const ACT_NEW = { delivery: { mode: "background" }, effect: "unverifiable", route: "synthetic_events" };
const ACT_TYPE_BACKGROUND = { code: "background_unavailable", escalation: { reason: "background input is dropped by this surface; retry this action with delivery_mode:\"foreground\".", recommended: "foreground" }, event_kind: "text_input", suggestion: "Retry this action with delivery_mode:\"foreground\".", target_class: "Chrome_WidgetWin_1" };
const ACT_TYPE_FOREGROUND = { delivery: { mode: "foreground" }, effect: "unverifiable", route: "global_input" };
const ACT_SEND = { delivery: { mode: "background" }, effect: "unverifiable", route: "synthetic_events" };
const ACT_SET_VALUE = { delivery: { mode: "background" }, effect: "verified", route: "uia_value_pattern" };
const ACT_CONFIRM_FOLDER = { delivery: { mode: "background" }, effect: "unverifiable", route: "uia_invoke" };
const WORKSPACE_ROOT = "C:\\mengbot-workspaces";
const WORKSPACE_PATH = join(WORKSPACE_ROOT, FIXTURE_WORKSPACE_NAME);
const workspace = { workspaceRoot: WORKSPACE_ROOT, workspaceName: FIXTURE_WORKSPACE_NAME };

const WINDOWS: CuaWindowRecord[] = [
  { pid: 45532, window_id: 94899498, title: "Chrome", is_on_screen: true, minimized: false, z_index: 2 },
  { pid: FIXTURE_PID, window_id: FIXTURE_WINDOW_ID, title: "继续修复 — DeepSeek Harness", is_on_screen: true, minimized: false, z_index: 4 },
];
const processNameOf = async (pid: number): Promise<string | null> => pid === FIXTURE_PID ? "DeepSeek Harness" : pid === 45532 ? "chrome" : null;

interface Call { tool: string; args: Record<string, unknown> }

function fakeDriver(snapshots: WindowSnapshot[]) {
  const calls: Call[] = [];
  let snapshotIndex = 0;
  const client: CuaClient = {
    async ensureDaemon() {},
    async listWindows() { return WINDOWS; },
    async call<T = unknown>(tool: string, args: Record<string, unknown>): Promise<T> {
      calls.push({ tool, args });
      if (tool === "get_window_state") {
        const snapshot = snapshots[Math.min(snapshotIndex, snapshots.length - 1)]!;
        snapshotIndex += 1;
        return snapshot as T;
      }
      if (tool === "type_text") return (args.delivery_mode === "foreground" ? ACT_TYPE_FOREGROUND : ACT_TYPE_BACKGROUND) as T;
      if (tool === "set_value") {
        if (args.element_token === "p00000002:35") return ACT_SET_VALUE as T;
        throw new Error(`unexpected set_value on ${String(args.element_token)}`);
      }
      if (tool === "click") {
        const token = String(args.element_token ?? "");
        if (token === "s00000001:15") return ACT_NEW as T;
        if (token === "p00000004:36") return ACT_CONFIRM_FOLDER as T;
        if (token === "s00000003:134") return ACT_SEND as T;
        throw new Error(`unexpected click on ${token}`);
      }
      throw new Error(`unexpected cua-driver tool ${tool}`);
    },
  };
  return { client, calls };
}

const fast = { pollIntervalMs: 1, workspaceTimeoutMs: 2_000, newConversationTimeoutMs: 2_000, deliveryTimeoutMs: 2_000, timeoutMs: 5_000, ...workspace, createWorkspaceDirectory: async () => {} };

/** The four setup snapshots every successful turn now needs before it is allowed to type. */
function workspaceSetup(): WindowSnapshot[] {
  return [folderPickerSnapshot("E:\\", "p00000002"), folderPickerSnapshot(WORKSPACE_PATH, "p00000004"), workspaceReadySnapshot()];
}

/** A copy of a snapshot whose main composer holds the given text (what a person typing in the app leaves behind). */
function withComposerValue(snapshot: WindowSnapshot, value: string): WindowSnapshot {
  return { ...snapshot, elements: (snapshot.elements ?? []).map((element) => element.role === "Edit" && element.frame && element.frame.x >= 280 ? { ...element, value } : element) };
}

describe("GUI snapshot locators", () => {
  it("picks the large visible 新建会话 button and never the hidden sidebar search Edit", () => {
    const old = oldRunningSnapshot();
    expect(visibleNewConversationButton(old)?.element_token).toBe("s00000001:3");
    expect(visibleNewConversationButton(old)?.frame).toEqual({ x: 12, y: 92, w: 256, h: 38 });
    expect(mainComposer(old)?.label).toMatch(/^发消息或创建任务/);
    expect(mainComposer(blankSnapshot())?.element_token).toBe("s00000002:124");
    expect(mainComposer(blankSnapshot())?.label).toMatch(/^描述你想要构建的内容/);
    expect(enabledSendButton(old)).toBeNull();
    expect(enabledSendButton(blankSnapshot())).toBeNull();
    expect(enabledSendButton(typedSnapshot())?.element_token).toBe("s00000003:134");
  });

  it("accepts only a verified blank new conversation", () => {
    expect(isBlankNewConversation(blankSnapshot())).toBe(true);
    expect(isBlankNewConversation(oldRunningSnapshot())).toBe(false);
    expect(isBlankNewConversation(typedSnapshot())).toBe(false);
    expect(isBlankNewConversation(generatingSnapshot())).toBe(false);
    expect(isBlankNewConversation(finalSnapshot())).toBe(false);
    // Even a window titled like a new conversation with the chat composer is an old conversation, not a blank one.
    const oldStyledAsBlank = { ...finalSnapshot(), window_title: "DeepSeek Harness" };
    expect(isBlankNewConversation(oldStyledAsBlank)).toBe(false);
  });

  it("locates the add-workspace button, the native Select Folder controls, and the new workspace row", () => {
    expect(visibleAddWorkspaceButton(oldRunningSnapshot())?.element_token).toBe("s00000001:15");
    expect(visibleAddWorkspaceButton(blankSnapshot())?.label).toBe("添加工作区");
    const picker = nativeFolderPicker(folderPickerSnapshot("E:\\", "p00000002"));
    expect(picker).toMatchObject({ edit: { element_token: "p00000002:35", label: "文件夹:" }, confirm: { element_token: "p00000002:36" }, cancel: { label: "取消" } });
    expect(nativeFolderPicker(blankSnapshot())).toBeNull();
    expect(nativeFolderPicker(oldRunningSnapshot())).toBeNull();
    expect(hasWorkspaceRow(workspaceReadySnapshot(), FIXTURE_WORKSPACE_NAME)).toBe(true);
    expect(hasWorkspaceRow(workspaceReadySnapshot(), "some-other-folder")).toBe(false);
    expect(hasWorkspaceRow(blankSnapshot(), FIXTURE_WORKSPACE_NAME)).toBe(false);
  });

  it("recognises generating and finished states in the main area only", () => {
    expect(isGenerating(oldRunningSnapshot())).toBe(true);
    expect(isGenerating(generatingSnapshot())).toBe(true);
    expect(isGenerating(finalSnapshot())).toBe(false);
    expect(statusDone(generatingSnapshot())).toBe(false);
    expect(statusDone(finalSnapshot())).toBe(true);
    const generating = readTurnState(generatingSnapshot(), FIXTURE_PROMPT);
    expect(generating).toMatchObject({ generating: true, done: false, userShown: true, answer: null, titleChanged: true, blocking: null });
    const done = readTurnState(finalSnapshot(), FIXTURE_PROMPT);
    expect(done).toMatchObject({ generating: false, done: true, userShown: true, answer: FIXTURE_ANSWER, failed: false, blocking: null });
  });

  it("reads only the final answer, never context injections, thinking text, status or timestamps", () => {
    const final = finalSnapshot();
    expect(extractAssistantAnswer(final, FIXTURE_PROMPT)).toBe("GUI测试");
    const answer = extractAssistantAnswer(final, FIXTURE_PROMPT)!;
    for (const noise of ["上下文注入", "思考", "The user wants", "已完成", "20:17", "只回复两个字"]) expect(answer).not.toContain(noise);
    // A numeric answer is still the answer, not part of the status bar tail.
    expect(extractAssistantAnswer(finalSnapshot(FIXTURE_PROMPT, "42"), FIXTURE_PROMPT)).toBe("42");
    // The old running conversation does not contain our prompt at all.
    expect(extractAssistantAnswer(oldRunningSnapshot(), FIXTURE_PROMPT)).toBeNull();
  });

  it("stops on dialogs and on sign-in / authorization / security wording", () => {
    expect(detectBlockingPrompt(finalSnapshot())).toBeNull();
    const dialog = withExtraElement(blankSnapshot(), { role: "Dialog", label: "登录", element_index: 900, frame: { x: 600, y: 300, w: 480, h: 260 } });
    expect(detectBlockingPrompt(dialog)).toBe("登录");
    const text = withExtraElement(blankSnapshot(), { role: "Text", label: "请先登录后继续", element_index: 901, frame: { x: 700, y: 300, w: 300, h: 20 } });
    expect(detectBlockingPrompt(text)).toBe("请先登录后继续");
    const auth = withExtraElement(blankSnapshot(), { role: "Button", label: "授权登录", element_index: 902, frame: { x: 700, y: 340, w: 120, h: 32 } });
    expect(detectBlockingPrompt(auth)).toBe("授权登录");
    const failed = withExtraElement(finalSnapshot(), { role: "Text", label: "运行出错", element_index: 903, frame: { x: 776, y: 500, w: 100, h: 20 } });
    expect(readTurnState(failed, FIXTURE_PROMPT).failed).toBe(true);
  });

  it("reads a real draft in the main composer but not zero-width cursor markers", () => {
    expect(composerDraftText(blankSnapshot())).toBe("");
    expect(composerDraftText(withComposerValue(blankSnapshot(), "\u200b\u200d\ufeff \u2060"))).toBe("");
    expect(composerDraftText(withComposerValue(blankSnapshot(), "i \u200b"))).toBe("i");
    expect(composerDraftText(withComposerValue(oldRunningSnapshot(), "我的草稿"))).toBe("我的草稿");
    expect(isBlankNewConversation(withComposerValue(blankSnapshot(), "i \u200b"))).toBe(false);
    expect(isBlankNewConversation(withComposerValue(blankSnapshot(), "\u200b"))).toBe(true);
  });

  it("normalises a prompt to the single line the GUI composer can safely type", () => {
    expect(prepareGuiPrompt("  first line\r\n\tsecond\tline  ")).toBe("first line second line");
    expect(() => prepareGuiPrompt(" \n\t ")).toThrowError(GuiTurnError);
  });
});

describe("runGuiTurn with a scripted cua-driver", () => {
  it("creates a fresh workspace first, types with the foreground escalation, verifies the value, sends, and reads the answer", async () => {
    const made: string[] = [];
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup(), typedSnapshot(), finalSnapshot()]);
    const result = await runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, createWorkspaceDirectory: async (folder) => { made.push(folder); } });
    expect(result.text).toBe(FIXTURE_ANSWER);
    expect(result).toMatchObject({ pid: FIXTURE_PID, windowId: FIXTURE_WINDOW_ID, sawGenerating: false, polls: 0 });
    expect(made).toEqual([WORKSPACE_PATH]);

    expect(calls.map((call) => call.tool)).toEqual([
      "get_window_state", "click", "get_window_state", "set_value", "get_window_state", "click", "get_window_state",
      "type_text", "type_text", "get_window_state", "click", "get_window_state",
    ]);
    // The visible add-workspace plus, not either 新建会话 button.
    expect(calls[1]!.args).toMatchObject({ pid: FIXTURE_PID, window_id: FIXTURE_WINDOW_ID, element_token: "s00000001:15", session: "mengbot-dsh-gui" });
    expect(calls[1]!.args).not.toHaveProperty("delivery_mode");
    // Point the native folder chooser at this turn's new empty folder and confirm the new-snapshot button.
    expect(calls[3]!.args).toMatchObject({ pid: FIXTURE_PID, window_id: FIXTURE_WINDOW_ID, element_token: "p00000002:35", value: WORKSPACE_PATH, session: "mengbot-dsh-gui" });
    expect(calls[3]!.args).not.toHaveProperty("delivery_mode");
    expect(calls[5]!.args).toMatchObject({ element_token: "p00000004:36" });
    // Only after DSH opened the new workspace's blank conversation is its main composer typed into.
    expect(calls[7]!.args).toMatchObject({ element_token: "s00000003:124", text: FIXTURE_PROMPT });
    expect(calls[7]!.args).not.toHaveProperty("delivery_mode");
    expect(calls[8]!.args).toMatchObject({ element_token: "s00000003:124", text: FIXTURE_PROMPT, delivery_mode: "foreground" });
    expect(calls[10]!.args).toMatchObject({ element_token: "s00000003:134" });
    expect(calls.filter((call) => call.tool === "click" && ["s00000001:3", "s00000002:3"].includes(String(call.args.element_token)))).toHaveLength(0);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36", "s00000003:134"]);
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(2);
  });

  it("waits through a generating snapshot with 停止生成 and returns only after 已完成 disappears the stop button", async () => {
    const { client } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup(), typedSnapshot(), generatingSnapshot(), generatingSnapshot(), finalSnapshot()]);
    const result = await runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast });
    expect(result.text).toBe(FIXTURE_ANSWER);
    expect(result.sawGenerating).toBe(true);
    expect(result.polls).toBe(2);
  });

  it("leaves an unsent draft in the existing conversation alone and still starts in a fresh workspace", async () => {
    const made: string[] = [];
    const previous = withComposerValue(oldRunningSnapshot(), "旧会话里的未发送草稿");
    const { client, calls } = fakeDriver([previous, ...workspaceSetup(), typedSnapshot(), finalSnapshot()]);
    const result = await runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, createWorkspaceDirectory: async (folder) => { made.push(folder); } });
    expect(result.text).toBe(FIXTURE_ANSWER);
    expect(made).toEqual([WORKSPACE_PATH]);
    // No action targets the old conversation's 新建会话 or composer; typing happens only after the new workspace opens blank.
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36", "s00000003:134"]);
    expect(calls.filter((call) => call.tool === "type_text").every((call) => call.args.element_token === "s00000003:124")).toBe(true);
  });

  it("stops untouched when someone starts typing into the new workspace conversation before the driver does", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup().slice(0, 2), withComposerValue(workspaceReadySnapshot(), "i \u200b")]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast })).rejects.toMatchObject({ code: "window_in_use", stage: "workspace-ready" });
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(0);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36"]);
  });

  it("never falls back to typing in the old conversation when the new workspace does not open a blank session", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup().slice(0, 2), oldRunningSnapshot(), oldRunningSnapshot(), oldRunningSnapshot()]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, newConversationTimeoutMs: 15 })).rejects.toMatchObject({ code: "workspace_failed", stage: "workspace-ready" });
    expect(calls.some((call) => call.tool === "type_text")).toBe(false);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36"]);
  });

  it("stops without typing when the native Select Folder dialog never opens", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), oldRunningSnapshot(), oldRunningSnapshot()]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, workspaceTimeoutMs: 15 })).rejects.toMatchObject({ code: "workspace_failed", stage: "workspace-picker" });
    expect(calls.some((call) => call.tool === "type_text" || call.tool === "set_value")).toBe(false);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15"]);
  });

  it("refuses to confirm the folder when the native edit does not hold the new workspace path", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), folderPickerSnapshot("E:\\", "p00000002"), folderPickerSnapshot("E:\\somewhere-else", "p00000004")]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast })).rejects.toMatchObject({ code: "workspace_failed", stage: "workspace-path" });
    expect(calls.filter((call) => call.tool === "set_value")).toHaveLength(1);
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(0);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15"]);
  });

  it("refuses to send when the composer value read back differs from the prompt", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup(), typedSnapshot(`${FIXTURE_PROMPT}X`), finalSnapshot()]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast })).rejects.toMatchObject({ code: "input_mismatch" });
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36"]);
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(2);
  });

  it("stops on a login / authorization dialog without typing or sending", async () => {
    const dialog = withExtraElement(workspaceReadySnapshot(), { role: "Dialog", label: "登录", element_index: 900, frame: { x: 600, y: 300, w: 480, h: 260 } });
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup().slice(0, 2), dialog]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast })).rejects.toMatchObject({ code: "blocked", stage: "workspace-ready" });
    expect(calls.some((call) => call.tool === "type_text")).toBe(false);
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36"]);
  });

  it("times out while still generating and never resends the prompt", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup(), typedSnapshot(), generatingSnapshot()]);
    await expect(runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, timeoutMs: 35, pollIntervalMs: 5 })).rejects.toMatchObject({ code: "timeout" });
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36", "s00000003:134"]);
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(2);
  });

  it("aborts waiting when the turn is stopped, without sending anything else", async () => {
    const { client, calls } = fakeDriver([oldRunningSnapshot(), ...workspaceSetup(), typedSnapshot(), generatingSnapshot()]);
    const controller = new AbortController();
    const running = runGuiTurn({ prompt: FIXTURE_PROMPT, client, processNameOf, ...fast, timeoutMs: 5_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 15);
    await expect(running).rejects.toMatchObject({ code: "aborted" });
    expect(calls.filter((call) => call.tool === "click").map((call) => call.args.element_token)).toEqual(["s00000001:15", "p00000004:36", "s00000003:134"]);
    expect(calls.filter((call) => call.tool === "type_text")).toHaveLength(2);
  });
});

describe("cua-driver CLI plumbing and the registered engine", () => {
  it("parses cua-driver stdout with a BOM and surrounding noise", () => {
    expect(parseCuaOutput("\uFEFF{\"ok\":true}")).toEqual({ ok: true });
    expect(parseCuaOutput("some log line\n{\"windows\":[]}\n")).toEqual({ windows: [] });
    expect(() => parseCuaOutput("not json")).toThrowError(CuaCliError);
  });

  it("resolves the bundled Windows driver and recognises the DeepSeek Harness process name", () => {
    expect(resolveCuaDriverPath({ platform: "linux", explicit: "x", exists: () => true })).toBeNull();
    expect(resolveCuaDriverPath({ platform: "win32", explicit: "C:\\x\\cua-driver.exe", exists: (path) => path === "C:\\x\\cua-driver.exe" })).toBe("C:\\x\\cua-driver.exe");
    expect(resolveCuaDriverPath({ platform: "win32", explicit: null, env: {}, exists: () => false, resourcesPath: "", cwd: "C:\\none", moduleDir: "C:\\none" })).toBeNull();
    expect(isHarnessProcessName("DeepSeek Harness")).toBe(true);
    expect(isHarnessProcessName("DeepSeek Harness.exe")).toBe(true);
    expect(isHarnessProcessName("chrome")).toBe(false);
    expect(createCuaCli({ driverPath: "C:\\none\\cua-driver.exe" }).startedDaemon).toBe(false);
  });

  it("registers deepseek 桌面端 with one honest placeholder model and no background text helper", async () => {
    expect(DSH_GUI_DRIVER_KIND).toBe("dshGui");
    expect(DSH_GUI_DISPLAY_NAME).toBe("deepseek 桌面端");
    expect(DshGuiDriver.metadata).toEqual({ displayName: "deepseek 桌面端", access: "custom" });
    expect(DshGuiDriver.models).toEqual({ default: "gui", options: [{ id: "gui", label: "由 deepseek 桌面端决定" }] });
    expect(DshGuiDriver.decodeConfig({ timeoutMs: 120_000, workspaceRoot: "  D:\\mengbot-workspaces  " })).toEqual({ timeoutMs: 120_000, workspaceRoot: "D:\\mengbot-workspaces" });
    expect(() => DshGuiDriver.decodeConfig({ workspaceRoot: "   " })).toThrow("workspaceRoot must be a non-empty string");
    const instance = await DshGuiDriver.create({ instanceId: "dshGui", displayName: undefined, environment: {}, enabled: true, config: DshGuiDriver.defaultConfig() });
    try {
      expect(instance.driverKind).toBe("dshGui");
      expect(instance.models).toEqual(DshGuiDriver.models);
      expect(instance.adapter.capabilities.sessionModelSwitch).toBe("unsupported");
      expect(instance.adapter.capabilities.agentsMcp).toBeUndefined();
      expect(instance.generateText).toBeUndefined();
      expect(instance.generateMemoryText).toBeUndefined();
      expect(instance.reviewPermission).toBeUndefined();
    } finally {
      await instance.dispose();
    }
    // The client-employee kind is wired end to end: creation, forced routing and the chat status line agree.
    expect(isWiredClientKind("dshGui")).toBe(true);
    expect(CLIENT_DRIVER_KINDS.dshGui).toBe("dshGui");
    expect(CLIENT_DISPLAY_NAMES.dshGui).toBe("deepseek 桌面端");
    expect(clientExecutionOf("dshGui")).toEqual({ driverKind: "dshGui", client: "deepseek 桌面端" });
  });
});
