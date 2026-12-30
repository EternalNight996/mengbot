// Pure reading of cua-driver window snapshots for the DeepSeek Harness desktop window.
//
// Everything here is deterministic: given the UIA snapshot cua-driver returned, decide where the visible
// “新建会话” button is, whether the main area is a blank new conversation, where the composer and the
// enabled “发送消息” button are, whether a turn is running or finished, and what the final answer text is.
// No process is started and no input is sent from this file.

export interface CuaFrame { x: number; y: number; w: number; h: number }

export interface CuaElement {
  role?: string;
  label?: string;
  value?: string;
  enabled?: boolean;
  frame?: CuaFrame;
  element_index?: number;
  element_token?: string;
  parent_index?: number;
  depth?: number;
  actions?: string[];
  in_web_content?: boolean;
  [key: string]: unknown;
}

export interface WindowSnapshot {
  window_title?: string;
  pid?: number;
  window_id?: number;
  snapshot_id?: string;
  elements?: CuaElement[];
  [key: string]: unknown;
}

export const HARNESS_PROCESS_NAME = "DeepSeek Harness";
export const HARNESS_WINDOW_NAME = "DeepSeek Harness";
export const HARNESS_WINDOW_SUFFIX = ` — ${HARNESS_WINDOW_NAME}`;
export const GUI_NEW_CONVERSATION_LABEL = "新建会话";
export const GUI_ADD_WORKSPACE_LABEL = "添加工作区";
export const GUI_SEND_LABEL = "发送消息";
export const GUI_STOP_LABEL = "停止生成";
export const GUI_GENERATING_PREFIX = "深度求索中";
export const GUI_COMPOSER_BLANK_PREFIX = "描述你想要构建的内容";
export const GUI_COMPOSER_CHAT_PREFIX = "发消息或创建任务";
export const GUI_MAIN_X = 280;

export function normalizeGuiText(value: unknown): string {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
}

export function isHarnessWindowTitle(title: unknown): boolean {
  const text = typeof title === "string" ? title.trim() : "";
  return text === HARNESS_WINDOW_NAME || text.endsWith(HARNESS_WINDOW_SUFFIX);
}

export function isBlankHarnessTitle(title: unknown): boolean {
  return typeof title === "string" && title.trim() === HARNESS_WINDOW_NAME;
}

function elementsOf(snapshot: WindowSnapshot): CuaElement[] {
  return Array.isArray(snapshot.elements) ? snapshot.elements : [];
}

export function mainElements(snapshot: WindowSnapshot): CuaElement[] {
  return elementsOf(snapshot).filter((element) => element.frame && element.frame.x >= GUI_MAIN_X && element.frame.w > 0);
}

/** The sidebar has a second, smaller “新建会话” button; only the large visible one starts a new conversation. */
export function visibleNewConversationButton(snapshot: WindowSnapshot): CuaElement | null {
  return elementsOf(snapshot).find((element) => element.role === "Button" && element.label === GUI_NEW_CONVERSATION_LABEL
    && element.enabled !== false && Boolean(element.frame) && element.frame!.w > 200 && element.frame!.h >= 36) ?? null;
}

/** The visible plus button labelled 添加工作区 that opens DSH's workspace folder flow. */
export function visibleAddWorkspaceButton(snapshot: WindowSnapshot): CuaElement | null {
  return elementsOf(snapshot).find((element) => element.role === "Button" && element.label === GUI_ADD_WORKSPACE_LABEL
    && element.enabled !== false && typeof element.element_token === "string" && Boolean(element.frame)
    && element.frame!.w > 0 && element.frame!.h > 0) ?? null;
}

export interface NativeFolderPicker {
  edit: CuaElement & { element_token: string };
  confirm: CuaElement & { element_token: string };
  cancel?: CuaElement & { element_token: string };
}

const folderText = (value: unknown) => String(value ?? "").replace(/[\u200b-\u200d\u2060\ufeff]/g, "").trim();

/** The Windows Select Folder chooser DSH opens for 添加工作区: its path Edit and confirm Button. */
export function nativeFolderPicker(snapshot: WindowSnapshot): NativeFolderPicker | null {
  const edit = elementsOf(snapshot).find((element) => element.role === "Edit" && typeof element.element_token === "string"
    && Array.isArray(element.actions) && element.actions.includes("set_value") && /^(?:文件夹|Folder)\s*[:：]?$/i.test(folderText(element.label)));
  const buttons = elementsOf(snapshot).filter((element) => element.role === "Button" && typeof element.element_token === "string" && element.enabled !== false);
  const confirm = buttons.find((element) => /^(?:选择文件夹|Select Folder)(?:\s*[（(].*)?$/i.test(folderText(element.label)));
  const cancel = buttons.find((element) => /^(?:取消|Cancel)(?:\s*[（(].*)?$/i.test(folderText(element.label)));
  if (!edit || !confirm) return null;
  return { edit: edit as CuaElement & { element_token: string }, confirm: confirm as CuaElement & { element_token: string }, cancel: cancel as (CuaElement & { element_token: string }) | undefined };
}

/** The sidebar now lists the freshly created workspace folder (and not merely an older active chat). */
export function hasWorkspaceRow(snapshot: WindowSnapshot, workspaceName: string): boolean {
  const wanted = folderText(workspaceName);
  return elementsOf(snapshot).some((element) => element.role === "TreeItem"
    && [element.label, element.value, element.title].some((value) => folderText(value) === wanted));
}

/** The main composer Edit. The sidebar search box is an Edit too and has no frame, so it is never picked. */
export function mainComposer(snapshot: WindowSnapshot): CuaElement | null {
  return elementsOf(snapshot).find((element) => element.role === "Edit" && Boolean(element.frame)
    && element.frame!.x >= GUI_MAIN_X && element.frame!.w >= 300 && typeof element.label === "string"
    && (element.label.startsWith(GUI_COMPOSER_BLANK_PREFIX) || element.label.startsWith(GUI_COMPOSER_CHAT_PREFIX))) ?? null;
}

export function enabledSendButton(snapshot: WindowSnapshot): CuaElement | null {
  return elementsOf(snapshot).find((element) => element.role === "Button" && element.label === GUI_SEND_LABEL
    && element.enabled === true && Boolean(element.frame) && element.frame!.x >= GUI_MAIN_X) ?? null;
}

export function isGenerating(snapshot: WindowSnapshot): boolean {
  return mainElements(snapshot).some((element) =>
    (element.role === "Button" && element.label === GUI_STOP_LABEL)
    || (typeof element.label === "string" && element.label.startsWith(GUI_GENERATING_PREFIX)));
}

function childrenMap(snapshot: WindowSnapshot): Map<number, CuaElement[]> {
  const map = new Map<number, CuaElement[]>();
  for (const element of elementsOf(snapshot)) {
    if (typeof element.parent_index !== "number" || typeof element.element_index !== "number") continue;
    const list = map.get(element.parent_index) ?? [];
    list.push(element);
    map.set(element.parent_index, list);
  }
  for (const list of map.values()) list.sort((a, b) => (a.element_index ?? 0) - (b.element_index ?? 0));
  return map;
}

/** Labels of an element and all its UIA descendants, in tree order. */
export function descendantLabels(snapshot: WindowSnapshot, root: CuaElement, map = childrenMap(snapshot)): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  const walk = (element: CuaElement) => {
    if (typeof element.element_index === "number") {
      if (seen.has(element.element_index)) return;
      seen.add(element.element_index);
    }
    if (typeof element.label === "string" && element.label.trim()) out.push(element.label.trim());
    if (typeof element.element_index === "number") for (const child of map.get(element.element_index) ?? []) walk(child);
  };
  walk(root);
  return out;
}

/** A finished status bar in the current conversation main area reads “已完成…”. */
export function statusDone(snapshot: WindowSnapshot): boolean {
  const map = childrenMap(snapshot);
  return mainElements(snapshot).some((element) => element.role === "StatusBar"
    && descendantLabels(snapshot, element, map).some((label) => label.includes("已完成")));
}

export function mainHasRuntimeError(snapshot: WindowSnapshot): boolean {
  return mainElements(snapshot).some((element) => element.role === "Text"
    && typeof element.label === "string" && normalizeGuiText(element.label).startsWith("运行出错"));
}

/** What a person has already put into the main composer. Zero-width cursor markers some editors expose are not text. */
export function composerDraftText(snapshot: WindowSnapshot): string {
  const composer = mainComposer(snapshot);
  return normalizeGuiText(composer?.value).replace(/[\u200b-\u200d\u2060\ufeff]/g, "").trim();
}

/** A blank new conversation: blank title, the blank-state composer, nothing typed, nothing running, no finished reply. */
export function isBlankNewConversation(snapshot: WindowSnapshot): boolean {
  if (!isBlankHarnessTitle(snapshot.window_title)) return false;
  const composer = mainComposer(snapshot);
  if (!composer || typeof composer.label !== "string" || !composer.label.startsWith(GUI_COMPOSER_BLANK_PREFIX)) return false;
  if (composerDraftText(snapshot).length > 0) return false;
  if (isGenerating(snapshot)) return false;
  if (statusDone(snapshot)) return false;
  return true;
}

const BLOCKING_ROLES = new Set(["dialog", "alertdialog"]);
const BLOCKING_LABEL_ROLES = new Set(["Button", "Text", "MenuItem", "Hyperlink", "TabItem"]);
const BLOCKING_LABELS: readonly RegExp[] = [
  /^(?:登录|登入|立即登录|去登录|请先登录|重新登录|授权|Sign in|Sign in now|Log in|Log in now)$/i,
  /^(?:授权登录|授权访问|申请授权|Authorize|Authorization required|权限请求|请求权限|安全提示|安全警告|安全验证|验证身份|Verify (?:your )?(?:identity|account)|Session expired|登录已过期|登录状态已失效)$/i,
  /需要登录|请先登录|登录已过期|登录状态已失效|重新登录后|授权后继续|Sign in to continue|Log in to continue|Authorization required|Authentication required/i,
  /^(?:允许访问|同意并继续|Allow access|Authorize app)$/i,
];

/**
 * Any dialog, or a sign-in / authorization / security wording in the window, stops the turn before acting.
 * The driver never clicks or fills anything in such a prompt; it only reports what it saw.
 */
export function detectBlockingPrompt(snapshot: WindowSnapshot): string | null {
  for (const element of elementsOf(snapshot)) {
    const role = typeof element.role === "string" ? element.role : "";
    const label = typeof element.label === "string" ? element.label.trim() : "";
    if (BLOCKING_ROLES.has(role.toLowerCase())) return label || role;
    if (!label || !BLOCKING_LABEL_ROLES.has(role)) continue;
    if (BLOCKING_LABELS.some((pattern) => pattern.test(label))) return label.slice(0, 120);
  }
  return null;
}

const CONTROL_ROLES = new Set(["Button", "MenuItem", "StatusBar", "TabItem", "TitleBar", "Edit", "CheckBox", "RadioButton", "ComboBox", "Hyperlink"]);
const TIMESTAMP = /^\d{1,2}:\d{2}(?::\d{2})?$/;

function insideControl(element: CuaElement, byIndex: Map<number, CuaElement>): boolean {
  let parent = element.parent_index;
  for (let guard = 0; typeof parent === "number" && parent !== 0 && guard < 64; guard += 1) {
    const ancestor = byIndex.get(parent);
    if (!ancestor) break;
    if (CONTROL_ROLES.has(ancestor.role ?? "")) return true;
    parent = ancestor.parent_index;
  }
  return false;
}

/** The Text node of the user message this turn typed, exact or (for a truncated bubble) a long prefix of it. */
export function findUserPrompt(snapshot: WindowSnapshot, prompt: string): CuaElement | null {
  const wanted = normalizeGuiText(prompt);
  if (!wanted) return null;
  const byIndex = new Map<number, CuaElement>();
  for (const element of elementsOf(snapshot)) if (typeof element.element_index === "number") byIndex.set(element.element_index, element);
  const candidates = mainElements(snapshot).filter((element) => element.role === "Text" && typeof element.label === "string"
    && normalizeGuiText(element.label).length > 0 && !insideControl(element, byIndex));
  const exact = candidates.find((element) => normalizeGuiText(element.label) === wanted);
  if (exact) return exact;
  const prefix = candidates
    .filter((element) => {
      const label = normalizeGuiText(element.label);
      return label.length >= Math.min(20, wanted.length) && wanted.startsWith(label);
    })
    .sort((a, b) => normalizeGuiText(b.label).length - normalizeGuiText(a.label).length);
  return prefix[0] ?? null;
}

function collectAnswerText(element: CuaElement, map: Map<number, CuaElement[]>, out: string[], seen: Set<number>): void {
  if (CONTROL_ROLES.has(element.role ?? "")) return;
  if (element.role === "Text") {
    const label = normalizeGuiText(element.label);
    if (label && !TIMESTAMP.test(label)) out.push(label);
    return;
  }
  if (typeof element.element_index === "number") {
    if (seen.has(element.element_index)) return;
    seen.add(element.element_index);
    for (const child of map.get(element.element_index) ?? []) collectAnswerText(child, map, out, seen);
  }
}

/**
 * The final answer block of the turn: top-level Text under the conversation group, after the status/thinking/context
 * blocks and before the assistant action toolbar (whose first button is “复制”). Context injections and thinking
 * summaries are Buttons and their child Texts, so they never leak into the answer.
 */
export function extractAssistantAnswer(snapshot: WindowSnapshot, prompt: string): string | null {
  const user = findUserPrompt(snapshot, prompt);
  if (!user || typeof user.element_index !== "number") return null;
  const byIndex = new Map<number, CuaElement>();
  for (const element of elementsOf(snapshot)) if (typeof element.element_index === "number") byIndex.set(element.element_index, element);
  let container = byIndex.get(user.parent_index ?? -1);
  for (let guard = 0; container && container.role !== "Group" && typeof container.parent_index === "number" && container.parent_index !== 0 && guard < 32; guard += 1) {
    container = byIndex.get(container.parent_index);
  }
  if (!container || container.role !== "Group" || typeof container.element_index !== "number") return null;
  const map = childrenMap(snapshot);
  const children = (map.get(container.element_index) ?? []).filter((child) => typeof child.element_index === "number");
  const copies = children.filter((child) => child.role === "Button" && child.label === "复制" && child.element_index! > user.element_index!);
  const toolbar = copies[copies.length - 1];
  if (!toolbar || typeof toolbar.element_index !== "number") return null;
  let boundary = user.element_index;
  let completionTail = false;
  for (const child of children) {
    const index = child.element_index!;
    if (index <= boundary || index >= toolbar.element_index) continue;
    const label = typeof child.label === "string" ? child.label.trim() : "";
    if (child.role === "StatusBar" || (child.role === "Button" && (label.startsWith("思考") || label.startsWith("上下文注入") || label === "复制"))) {
      boundary = index;
      completionTail = false;
    } else if (child.role === "Text" && (label.startsWith("已完成") || label.startsWith(GUI_GENERATING_PREFIX))) {
      boundary = index;
      completionTail = label.startsWith("已完成");
    } else if (completionTail && child.role === "Text" && (/^\d+$/.test(label) || label === "秒")) {
      boundary = index;
      if (label === "秒") completionTail = false;
    } else if (child.role === "Text") {
      completionTail = false;
    }
  }
  const out: string[] = [];
  const seen = new Set<number>();
  for (const child of children) {
    const index = child.element_index!;
    if (index <= boundary || index >= toolbar.element_index) continue;
    collectAnswerText(child, map, out, seen);
  }
  const answer = out.join("\n").trim();
  return answer || null;
}

export interface TurnReading {
  blocking: string | null;
  generating: boolean;
  done: boolean;
  userShown: boolean;
  answer: string | null;
  failed: boolean;
  titleChanged: boolean;
}

export function readTurnState(snapshot: WindowSnapshot, prompt: string): TurnReading {
  return {
    blocking: detectBlockingPrompt(snapshot),
    generating: isGenerating(snapshot),
    done: statusDone(snapshot),
    userShown: findUserPrompt(snapshot, prompt) !== null,
    answer: extractAssistantAnswer(snapshot, prompt),
    failed: mainHasRuntimeError(snapshot),
    titleChanged: !isBlankHarnessTitle(snapshot.window_title),
  };
}
