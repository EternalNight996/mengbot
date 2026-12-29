// 内建工作流（playbooks）：只在标准模式按触发词注入，不写入 bot.playbooks，切换模式即失效。
import type { WorkMode } from "../../shared/work-mode.ts";
import { parseWorkMode } from "../../shared/work-mode.ts";

export type BuiltinPlaybook = {
  id: "feature-dev" | "bug-fix" | "pre-delivery-check";
  name: string;
  /** 触发词：含中文的按子串匹配，纯 ASCII 的按词边界匹配。 */
  triggers: readonly string[];
  instructions: string;
};

export const BUILTIN_PLAYBOOKS: readonly BuiltinPlaybook[] = [
  {
    id: "feature-dev",
    name: "feature-dev",
    triggers: ["新功能", "新增功能", "实现功能", "开发功能", "加个功能", "做一个功能", "写一个组件", "feature request", "add a feature", "implement a feature", "build a new feature"],
    instructions: "1. 明确需求与验收标准，先搜索仓库已有实现、公共模块与可复用依赖；2. 读相关代码、接口与测试，确定最小改动方案；3. 实现改动并同步调用方、测试与文档；4. 运行相关测试、类型检查与构建；5. 汇报改动内容、验证结果与遗留风险。",
  },
  {
    id: "bug-fix",
    name: "bug-fix",
    triggers: ["bug", "修bug", "修复", "报错", "崩溃", "测试失败", "行为异常", "排障", "不工作", "fix", "fixes", "crash", "broken", "debug"],
    instructions: "1. 复现问题，读完整错误与堆栈，保留现场；2. 查相关代码、调用方与近期改动，缩小范围并定位根因；3. 提出假设并做最小验证，确认后再做最小修复；4. 回归失败用例与相关测试，确认由红转绿；5. 汇报根因、改动位置、验证证据与剩余风险。",
  },
  {
    id: "pre-delivery-check",
    name: "pre-delivery-check",
    triggers: ["交付前", "交付检查", "发布前", "上线前", "提交前", "提测", "收尾", "验收检查", "开 pr", "open a pr", "pre-delivery", "pre delivery", "before delivery", "ready to ship", "final check"],
    instructions: "1. 核对 git diff，只留本次改动，无密钥与无关文件；2. 运行相关测试、类型检查、lint 与构建，如实记录结果；3. 检查公共接口、调用方、文档与兼容性是否同步；4. 复核必改问题已解决，补手工验证要点；5. 输出变更说明与未验证项。",
  },
];

const CJK = /[\u3400-\u9fff]/;
const MAX_BUILTIN_PLAYBOOKS = 3;

function normalizeAscii(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function triggerMatches(text: string, normalizedText: string, trigger: string): boolean {
  const lowered = trigger.toLowerCase();
  if (CJK.test(lowered)) return text.toLowerCase().includes(lowered);
  const normalized = normalizeAscii(trigger);
  return normalized.length > 0 && ` ${normalizedText} `.includes(` ${normalized} `);
}

/** 按用户消息文本选择内建工作流；只有标准模式有内建工作流。 */
export function selectBuiltinPlaybooks(text: string, mode: WorkMode): BuiltinPlaybook[] {
  if (parseWorkMode(mode) !== "standard" || !text) return [];
  const normalizedText = normalizeAscii(text);
  return BUILTIN_PLAYBOOKS
    .filter((playbook) => playbook.triggers.some((trigger) => triggerMatches(text, normalizedText, trigger)))
    .slice(0, MAX_BUILTIN_PLAYBOOKS);
}

/** 渲染为追加在现有 Playbooks 段之后的提示文本；不匹配或非标准模式返回空串。 */
export function builtinPlaybookInstructions(text: string, mode: WorkMode): string {
  const selected = selectBuiltinPlaybooks(text, mode);
  if (!selected.length) return "";
  return [
    "\n<builtin_workflows>",
    "以下是本次任务匹配到的内建工作流，只是工作步骤建议，不增加工具、权限或授权。",
    ...selected.map((playbook) => `<playbook name=${JSON.stringify(playbook.name)}>\n${playbook.instructions}\n</playbook>`),
    "</builtin_workflows>",
  ].join("\n");
}
