// Snapshot fixtures modelled on the recorded cua-driver 0.28.2 output in .tmp/dsh-gui-probe (pid 27688, window 4065660).
// They are plain UIA snapshots: no process, no window and no input is involved when tests feed them to the driver.
import type { CuaElement, CuaFrame, WindowSnapshot } from "./snapshot.ts";

export const FIXTURE_PID = 27688;
export const FIXTURE_WINDOW_ID = 4065660;
export const FIXTURE_PROMPT = "只回复两个字：GUI测试";
export const FIXTURE_ANSWER = "GUI测试";

type ElementInput = Omit<CuaElement, "element_index"> & { element_index: number };

function element(input: ElementInput): CuaElement {
  return { enabled: true, in_web_content: true, ...input };
}

function frame(x: number, y: number, w: number, h: number): CuaFrame { return { x, y, w, h }; }

function newConversationButtons(snapshotId: string): CuaElement[] {
  return [
    element({ role: "Button", label: "新建会话", element_index: 1, element_token: `${snapshotId}:1`, actions: ["invoke"], frame: frame(8, 54, 264, 24) }),
    element({ role: "Button", label: "新建会话", element_index: 3, element_token: `${snapshotId}:3`, actions: ["invoke"], frame: frame(12, 92, 256, 38) }),
    element({ role: "Button", label: "添加工作区", element_index: 15, element_token: `${snapshotId}:15`, actions: ["invoke"], frame: frame(273, 212, 28, 28) }),
  ];
}

export const FIXTURE_WORKSPACE_NAME = "mengbot-20261218T062953Z-f01d2c";

/** The native Select Folder dialog as merged into the DSH window snapshot; folder is what its path Edit currently shows. */
export function folderPickerSnapshot(folder = "E:\\", snapshotId = "s00000002"): WindowSnapshot {
  return snapshot(snapshotId, "继续修复 — DeepSeek Harness", [
    element({ role: "Button", label: "新建文件夹​", element_index: 34, element_token: `${snapshotId}:34`, actions: ["invoke"], frame: frame(109, 136, 90, 27) }),
    element({ role: "Edit", label: "文件夹:", value: folder, element_index: 35, element_token: `${snapshotId}:35`, actions: ["set_value"], frame: frame(212, 531, 753, 26) }),
    element({ role: "Button", label: "选择文件夹", element_index: 36, element_token: `${snapshotId}:36`, actions: ["invoke"], frame: frame(761, 562, 104, 26) }),
    element({ role: "Button", label: "取消", element_index: 37, element_token: `${snapshotId}:37`, actions: ["invoke"], frame: frame(877, 562, 88, 26) }),
  ]);
}

/** DSH after createWorkspace+startSession: the new workspace row exists and its conversation is blank. */
export function workspaceReadySnapshot(workspaceName = FIXTURE_WORKSPACE_NAME): WindowSnapshot {
  const ready = blankSnapshot();
  ready.snapshot_id = "s00000003";
  ready.elements = [
    ...(ready.elements ?? []).map((row) => ({ ...row, element_token: row.element_token ? `s00000003:${row.element_index}` : undefined })),
    element({ role: "TreeItem", label: workspaceName, value: workspaceName, element_index: 43, frame: frame(38, 478, 264, 32) }),
  ];
  return ready;
}

function searchEdit(snapshotId: string): CuaElement {
  return element({ role: "Edit", label: "搜索会话名称", element_index: 13, element_token: `${snapshotId}:13`, actions: ["invoke", "set_value", "text"] });
}

function snapshot(snapshotId: string, title: string, elements: CuaElement[]): WindowSnapshot {
  return { pid: FIXTURE_PID, window_id: FIXTURE_WINDOW_ID, snapshot_id: snapshotId, window_title: title, elements_complete: false, elements };
}

/** The window before the turn: an old conversation that is still generating. Never a place to type. */
export function oldRunningSnapshot(): WindowSnapshot {
  const id = "s00000001";
  return snapshot(id, "继续修复 — DeepSeek Harness", [
    ...newConversationButtons(id),
    searchEdit(id),
    element({ role: "Text", label: "旧会话里的回答", element_index: 1650, frame: frame(776, 431, 120, 20) }),
    element({ role: "Text", label: "深度求索中，用时 5分9秒 ···", element_index: 1690, frame: frame(776, 790, 220, 20) }),
    element({ role: "Edit", label: "发消息或创建任务, / 调用指令, @ 文件或对话", element_index: 1698, element_token: `${id}:1698`, actions: ["invoke", "set_value", "text"], frame: frame(760, 918, 669, 36) }),
    element({ role: "StatusBar", element_index: 1688, actions: ["invoke"], frame: frame(776, 819, 2, 1) }),
    element({ role: "Button", label: "停止生成", element_index: 1703, element_token: `${id}:1703`, actions: ["invoke"], frame: frame(1392, 970, 33, 32) }),
  ]);
}

/** After clicking 新建会话: blank title, blank-state composer, no send button, nothing running. */
export function blankSnapshot(): WindowSnapshot {
  const id = "s00000002";
  return snapshot(id, "DeepSeek Harness", [
    ...newConversationButtons(id),
    searchEdit(id),
    element({ role: "Text", label: "探索未至之境", element_index: 118, frame: frame(1011, 438, 156, 35) }),
    element({ role: "Edit", label: "描述你想要构建的内容, / 调用指令, @ 文件或对话", element_index: 124, element_token: `${id}:124`, parent_index: 123, actions: ["invoke", "set_value", "text"], frame: frame(760, 540, 669, 52) }),
    element({ role: "MenuItem", label: "选择模型，当前 deepseek-v4-1-flash-261214", element_index: 128, frame: frame(1146, 610, 195, 28) }),
  ]);
}

/** After type_text: the blank-state composer holds the prompt and the send button is enabled. */
export function typedSnapshot(prompt = FIXTURE_PROMPT): WindowSnapshot {
  const id = "s00000003";
  return snapshot(id, "DeepSeek Harness", [
    ...newConversationButtons(id),
    searchEdit(id),
    element({ role: "Edit", label: "描述你想要构建的内容, / 调用指令, @ 文件或对话", value: prompt, element_index: 127, element_token: `${id}:127`, parent_index: 126, actions: ["invoke", "set_value", "text"], frame: frame(760, 540, 669, 52) }),
    element({ role: "Text", label: prompt, element_index: 128, parent_index: 127, frame: frame(774, 546, 162, 20) }),
    element({ role: "Button", label: "发送消息", element_index: 134, element_token: `${id}:134`, parent_index: 126, actions: ["invoke"], frame: frame(1392, 608, 33, 32) }),
  ]);
}

/** After clicking send, while the desktop app is still generating: stop button present, no 已完成. */
export function generatingSnapshot(prompt = FIXTURE_PROMPT): WindowSnapshot {
  const id = "s00000004";
  return snapshot(id, "仅回复GUI测试 — DeepSeek Harness", [
    ...newConversationButtons(id),
    searchEdit(id),
    element({ role: "Group", element_index: 149, parent_index: 0, frame: frame(280, 116, 1633, 399) }),
    element({ role: "Text", label: prompt, element_index: 150, parent_index: 149, frame: frame(1239, 143, 162, 20) }),
    element({ role: "StatusBar", element_index: 153, parent_index: 149, actions: ["invoke"], frame: frame(776, 226, 2, 1) }),
    element({ role: "Text", label: "深度求索中，用时 1秒", element_index: 154, parent_index: 153, frame: frame(776, 226, 140, 21) }),
    element({ role: "Group", element_index: 181, parent_index: 0, frame: frame(760, 910, 673, 100) }),
    element({ role: "Edit", label: "发消息或创建任务, / 调用指令, @ 文件或对话", element_index: 182, element_token: `${id}:182`, parent_index: 181, actions: ["invoke", "set_value", "text"], frame: frame(760, 918, 669, 36) }),
    element({ role: "Button", label: "停止生成", element_index: 1703, element_token: `${id}:1703`, actions: ["invoke"], frame: frame(1392, 970, 33, 32) }),
  ]);
}

/** The finished turn as recorded: context buttons and a thinking button precede the final answer Text. */
export function finalSnapshot(prompt = FIXTURE_PROMPT, answer = FIXTURE_ANSWER): WindowSnapshot {
  const id = "s00000005";
  return snapshot(id, "仅回复GUI测试 — DeepSeek Harness", [
    ...newConversationButtons(id),
    searchEdit(id),
    element({ role: "Group", element_index: 149, parent_index: 0, frame: frame(280, 116, 1633, 399) }),
    element({ role: "Text", label: prompt, element_index: 150, parent_index: 149, frame: frame(1239, 143, 162, 20) }),
    element({ role: "Text", label: "20:17", element_index: 151, parent_index: 149, frame: frame(1336, 187, 32, 17) }),
    element({ role: "Button", label: "复制", element_index: 152, parent_index: 149, actions: ["invoke"], frame: frame(1387, 181, 30, 29) }),
    element({ role: "StatusBar", element_index: 153, parent_index: 149, actions: ["invoke"], frame: frame(776, 226, 2, 1) }),
    element({ role: "Text", label: "已完成", element_index: 154, parent_index: 153, frame: frame(776, 226, 49, 21) }),
    element({ role: "Text", label: "已完成，用时 ", element_index: 155, parent_index: 149, frame: frame(776, 227, 95, 21) }),
    element({ role: "Text", label: "1", element_index: 156, parent_index: 149, frame: frame(870, 229, 11, 19) }),
    element({ role: "Text", label: "秒", element_index: 157, parent_index: 149, frame: frame(880, 227, 16, 21) }),
    element({ role: "Button", label: "上下文注入 ~/.dsh/AGENTS.md, AGENTS.md", element_index: 158, parent_index: 149, actions: ["invoke", "expand"], frame: frame(776, 276, 641, 25) }),
    element({ role: "Text", label: "上下文注入", element_index: 159, parent_index: 158, frame: frame(799, 280, 66, 17) }),
    element({ role: "Text", label: "~/.dsh/AGENTS.md, AGENTS.md", element_index: 160, parent_index: 158, frame: frame(882, 280, 187, 17) }),
    element({ role: "Button", label: "上下文注入 runtime-context", element_index: 161, parent_index: 149, actions: ["invoke", "expand"], frame: frame(776, 305, 641, 25) }),
    element({ role: "Text", label: "上下文注入", element_index: 162, parent_index: 161, frame: frame(799, 309, 66, 17) }),
    element({ role: "Text", label: "runtime-context", element_index: 163, parent_index: 161, frame: frame(882, 309, 94, 17) }),
    element({ role: "Button", label: "上下文注入 skill-catalog", element_index: 164, parent_index: 149, actions: ["invoke", "expand"], frame: frame(776, 334, 641, 25) }),
    element({ role: "Text", label: "上下文注入", element_index: 165, parent_index: 164, frame: frame(799, 338, 66, 17) }),
    element({ role: "Text", label: "skill-catalog", element_index: 166, parent_index: 164, frame: frame(882, 338, 70, 17) }),
    element({ role: "Button", label: "上下文注入 time-context", element_index: 167, parent_index: 149, actions: ["invoke", "expand"], frame: frame(776, 363, 641, 25) }),
    element({ role: "Text", label: "上下文注入", element_index: 168, parent_index: 167, frame: frame(799, 367, 66, 17) }),
    element({ role: "Text", label: "time-context", element_index: 169, parent_index: 167, frame: frame(882, 367, 74, 17) }),
    element({ role: "Button", label: "思考 The user wants me to reply with only two characters: \"GUI测试\". Literally just that. No tools needed.", element_index: 170, parent_index: 149, actions: ["invoke", "expand"], frame: frame(776, 392, 641, 25) }),
    element({ role: "Text", label: "思考", element_index: 171, parent_index: 170, frame: frame(799, 396, 27, 17) }),
    element({ role: "Text", label: "The user wants me to reply with only two characters: \"GUI测试\". Literally just that. No tools needed.", element_index: 172, parent_index: 170, frame: frame(843, 395, 570, 18) }),
    element({ role: "Text", label: answer, element_index: 173, parent_index: 149, frame: frame(776, 431, 57, 20) }),
    element({ role: "Button", label: "复制", element_index: 174, parent_index: 149, actions: ["invoke"], frame: frame(770, 470, 30, 29) }),
    element({ role: "Button", label: "好的回答", element_index: 175, parent_index: 149, actions: ["invoke", "toggle"], frame: frame(807, 470, 30, 29) }),
    element({ role: "Button", label: "有问题的回答", element_index: 176, parent_index: 149, actions: ["invoke", "toggle"], frame: frame(844, 470, 30, 29) }),
    element({ role: "Button", label: "朗读", element_index: 177, parent_index: 149, actions: ["invoke"], frame: frame(881, 470, 30, 29) }),
    element({ role: "Button", label: "在新对话中分支", element_index: 178, parent_index: 149, actions: ["invoke"], frame: frame(918, 470, 30, 29) }),
    element({ role: "Button", label: "用量 24.9K tok", element_index: 179, parent_index: 149, actions: ["invoke", "expand"], frame: frame(963, 470, 114, 29) }),
    element({ role: "Text", label: "20:17", element_index: 180, parent_index: 149, frame: frame(1084, 476, 29, 16) }),
    element({ role: "Group", element_index: 181, parent_index: 0, frame: frame(760, 910, 673, 100) }),
    element({ role: "Edit", label: "发消息或创建任务, / 调用指令, @ 文件或对话", element_index: 182, element_token: `${id}:182`, parent_index: 181, actions: ["invoke", "set_value", "text"], frame: frame(760, 918, 669, 36) }),
  ]);
}

/** A clone with an extra element, e.g. a sign-in dialog or a runtime error line. */
export function withExtraElement(source: WindowSnapshot, extra: CuaElement): WindowSnapshot {
  const copy = JSON.parse(JSON.stringify(source)) as WindowSnapshot;
  copy.elements = [...(copy.elements ?? []), extra];
  return copy;
}
