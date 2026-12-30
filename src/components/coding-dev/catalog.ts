// Static catalog for the Coding workbench home: templates, the six-stage flow and the developer tools.
// Every prompt only asks the assistant to move one stage forward; artifacts live under coding/<task-slug>/.
import type { LocaleKey } from "@/locales";
import type { CodingStageId } from "../../../shared/workbench-artifacts.ts";
import type { WorkbenchReferenceDefs } from "../workbench/use-workbench-composer";

export const CODING_REFERENCES: WorkbenchReferenceDefs = {
  "coding-workflow": { id: "coding-workflow", kind: "skill", token: "/coding-workflow", nameKey: "codingDev.ref.codingWorkflow", detailKey: "codingDev.ref.codingWorkflow.detail" },
  "mb-debugging": { id: "mb-debugging", kind: "skill", token: "/mb-debugging", nameKey: "codingDev.ref.mbDebugging", detailKey: "codingDev.ref.mbDebugging.detail" },
  "mb-testing-verification": { id: "mb-testing-verification", kind: "skill", token: "/mb-testing-verification", nameKey: "codingDev.ref.mbTesting", detailKey: "codingDev.ref.mbTesting.detail" },
  "mb-code-review": { id: "mb-code-review", kind: "skill", token: "/mb-code-review", nameKey: "codingDev.ref.mbCodeReview", detailKey: "codingDev.ref.mbCodeReview.detail" },
};

export type CodingTemplateId = "feature" | "bugfix" | "refactor" | "review" | "onboard";

export interface CodingTemplate {
  id: CodingTemplateId;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  outputKey: LocaleKey;
  refs: readonly string[];
  prompt: string;
}

const ARTIFACT_NOTE = "把产物写到任务工作区的 coding/<task-slug>/ 下（slug 用小写字母、数字、连字符；可在 meta.json 写 title/project/branch/engine 供「最近开发任务」显示）；不要自动 git commit 或 push。";

export const CODING_TEMPLATES: readonly CodingTemplate[] = [
  {
    id: "feature", nameKey: "codingDev.template.feature.name", descKey: "codingDev.template.feature.desc", outputKey: "codingDev.template.feature.output",
    refs: ["coding-workflow", "mb-testing-verification"],
    prompt: "我想开发一个新功能。请按 /coding-workflow 的「需求→规格→计划→实现→验证→交付」推进：先向我确认目标、范围与验收标准（缺信息只问 1–3 个关键问题），" + ARTIFACT_NOTE,
  },
  {
    id: "bugfix", nameKey: "codingDev.template.bugfix.name", descKey: "codingDev.template.bugfix.desc", outputKey: "codingDev.template.bugfix.output",
    refs: ["mb-debugging", "mb-testing-verification"],
    prompt: "我遇到了一个 Bug。请按 /mb-debugging 先复现、找根因、做最小修复并补回归测试，再用 /mb-testing-verification 真实运行验证。" + ARTIFACT_NOTE,
  },
  {
    id: "refactor", nameKey: "codingDev.template.refactor.name", descKey: "codingDev.template.refactor.desc", outputKey: "codingDev.template.refactor.output",
    refs: ["coding-workflow", "mb-code-review"],
    prompt: "我想重构或迁移一段代码，要求对外行为保持不变。请按 /coding-workflow 先写现状清单、规格与分步迁移计划，再小步实施并用测试证明行为不变，最后按 /mb-code-review 自审。" + ARTIFACT_NOTE,
  },
  {
    id: "review", nameKey: "codingDev.template.review.name", descKey: "codingDev.template.review.desc", outputKey: "codingDev.template.review.output",
    refs: ["mb-code-review"],
    prompt: "请对当前改动做一次代码评审：按 /mb-code-review 读 diff、调用方与测试，按严重度列出问题并标注 文件:行号，给出可合/需修改后合/需重做的结论。只评审，不要改代码，除非我明确要求。" + ARTIFACT_NOTE,
  },
  {
    id: "onboard", nameKey: "codingDev.template.onboard.name", descKey: "codingDev.template.onboard.desc", outputKey: "codingDev.template.onboard.output",
    refs: ["coding-workflow"],
    prompt: "我是第一次接手这个仓库。请先阅读仓库的 AGENTS.md、README 与目录结构，梳理架构地图、关键调用链、启动/测试/验证方式与风险点。只读调研，不要修改代码。" + ARTIFACT_NOTE,
  },
];

export interface CodingStage {
  id: CodingStageId;
  nameKey: LocaleKey;
  hintKey: LocaleKey;
  refs: readonly string[];
  prompt: string;
}

export const CODING_STAGES_UI: readonly CodingStage[] = [
  {
    id: "requirement", nameKey: "codingDev.stage.requirement.name", hintKey: "codingDev.stage.requirement.hint", refs: ["coding-workflow"],
    prompt: "请为这个编程任务做需求梳理：复述目标、范围、非目标与验收标准；缺信息就问我 1–3 个关键问题。把结果写入 coding/<task-slug>/brief.md，然后停下来等我确认，不要改代码。",
  },
  {
    id: "spec", nameKey: "codingDev.stage.spec.name", hintKey: "codingDev.stage.spec.hint", refs: ["coding-workflow"],
    prompt: "请基于已确认的需求写规格：背景、目标、非目标、对外行为/接口或数据变化、验收方式与风险，写入 coding/<task-slug>/spec.md。规格需要我确认，确认前不要改代码。",
  },
  {
    id: "plan", nameKey: "codingDev.stage.plan.name", hintKey: "codingDev.stage.plan.hint", refs: ["coding-workflow"],
    prompt: "请把规格拆成可勾选的任务清单：每项写明涉及的文件、改动要点与验证方式，写入 coding/<task-slug>/plan.md 与 tasks.md。不要开始实现。",
  },
  {
    id: "implement", nameKey: "codingDev.stage.implement.name", hintKey: "codingDev.stage.implement.hint", refs: ["coding-workflow"],
    prompt: "请按 coding/<task-slug>/plan.md 小步实现：先读仓库 AGENTS.md 与现有实现，复用公共模块，只改与任务相关的文件；把每次改动的文件与原因写入 notes.md。不要自动 git commit/push。",
  },
  {
    id: "verify", nameKey: "codingDev.stage.verify.name", hintKey: "codingDev.stage.verify.hint", refs: ["mb-testing-verification"],
    prompt: "请验证这次改动：真实运行相关的类型检查、测试、lint 或构建，把命令、退出码与结果摘要写入 coding/<task-slug>/verification.md；失败就如实记录并说明下一步。",
  },
  {
    id: "delivery", nameKey: "codingDev.stage.delivery.name", hintKey: "codingDev.stage.delivery.hint", refs: ["coding-workflow", "mb-code-review"],
    prompt: "请整理交付：更新 coding/<task-slug>/delivery.md（变更、验证结果、未完成项与待确认项），并按 /mb-code-review 自检；未经我明确要求不要提交或推送。",
  },
];

export type CodingToolId = "open-project" | "spec-driven" | "engineering-discipline";

export interface CodingTool {
  id: CodingToolId;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  refs: readonly string[];
  prompt?: string;
}

export const CODING_TOOLS: readonly CodingTool[] = [
  { id: "open-project", nameKey: "codingDev.tool.openProject.name", descKey: "codingDev.tool.openProject.desc", refs: ["coding-workflow"] },
  {
    id: "spec-driven", nameKey: "codingDev.tool.openspec.name", descKey: "codingDev.tool.openspec.desc", refs: ["coding-workflow"],
    prompt: "请用规格驱动的做法帮我：先不写代码，先澄清需求并写出可评审的规格（spec.md）与任务计划（plan.md、tasks.md），等我确认后再实现。产物放到任务工作区的 coding/<task-slug>/ 下。",
  },
  {
    id: "engineering-discipline", nameKey: "codingDev.tool.superpowers.name", descKey: "codingDev.tool.superpowers.desc", refs: ["coding-workflow", "mb-code-review"],
    prompt: "请按工程纪律来做：先规划并列出任务清单，小步实现并先写或更新测试，完成后做代码评审与交付自检；任何结论都要有真实命令或测试结果作证据，不要自动 git commit/push。",
  },
];

/** Prompt for the Open project tool when a folder was chosen with the native picker. */
export function openedProjectPrompt(path: string): string {
  return "项目路径：" + path + "\n\n请先只读阅读该仓库的 AGENTS.md、README 与目录结构，说明启动、测试与验证方式，并等待我的开发任务；现在不要修改任何文件。";
}

/** Prompt for the Open project tool when no native picker is available. */
export const OPEN_PROJECT_FALLBACK_PROMPT = "我想在一个本地项目上开发。请先让我提供项目路径，然后只读阅读该仓库的 AGENTS.md、README 与目录结构，说明启动、测试与验证方式；现在不要修改文件。";
