// server/runtime/auto-assign-eval.test.ts
// 需求「阈值标注评测」的脚手架：36 条「角色 → 期望模型」人工标注样本，直接跑自动分配并算准确率。
// 注意：样本是构造的，只验证「角色分类 + 能力底线 + 成本分档」是否按预期工作，不等于真实流量校准；
// 真实校准靠决策日志积累（每次新建落一条，见 server/decision-log.ts）。
import { describe, expect, it } from "vitest";
import { selectAutoAssignment, type AutoAssignInstance, type UnitTaskPrice } from "./auto-assign.ts";

const usd = (inputPerMillion: number, outputPerMillion: number): UnitTaskPrice => ({ inputPerMillion, outputPerMillion });

const PRICES: Record<string, UnitTaskPrice> = {
  "deepseek-v4-flash": usd(0.1, 0.3),
  "deepseek-v4-pro": usd(0.5, 1.5),
  "claude-sonnet-5": usd(3, 15),
  "claude-haiku-4.5": usd(0.8, 4),
  "qwen-3.5": usd(0.2, 0.6),
  "deepseek-v4-flash:free": usd(0, 0),
};

function instance(instanceId: string, driverKind: string, models: string[]): AutoAssignInstance {
  return {
    instanceId, driverKind, state: "available", authenticated: true, billing: "metered",
    freeFallback: false, enabled: true, hidden: false, disabledModels: [],
    offered: models, seedModels: models, defaultModel: models[0]!,
  };
}

const INSTANCES: AutoAssignInstance[] = [
  instance("deepseek", "deepseekAgent", ["deepseek-v4-flash", "deepseek-v4-pro"]),
  instance("claude", "claudeAgent", ["claude-sonnet-5", "claude-haiku-4.5"]),
  instance("qwen", "qwenAgent", ["qwen-3.5"]),
  instance("openrouter", "openrouter", ["deepseek-v4-flash:free"]),
];

interface Sample { role: string; expect: string; cohort: string }

const codeRoles = [
  "代码工程师", "后端工程师", "前端开发", "自动化运维", "多步任务助手", "全栈开发",
  "脚本开发", "架构设计", "数据管道开发", "CI/CD 开发", "API 集成开发", "单元测试工程师",
];
const writingRoles = [
  "文案编辑", "研究报告", "翻译助手", "产品分析", "技术报告", "内容策划",
  "市场分析", "编辑校对", "论文研究", "设计评审", "写作助手",
];
const chatRoles = [
  "闲聊助手", "日程提醒", "FAQ 问答", "客服问候", "群聊水友", "标题生成",
  "待办清单", "天气播报", "打卡提醒", "欢迎语助手", "表情包助手", "值班提醒",
];

const CASES: Sample[] = [
  ...codeRoles.map((role) => ({ role, expect: "deepseek-v4-pro", cohort: "代码（高能力）" })),
  ...writingRoles.map((role) => ({ role, expect: "qwen-3.5", cohort: "研究/写作（中能力）" })),
  // 产品口径：摘要=任意能力，最便宜的免费池应该赢。classifyRole 已把「总结 / summary」从写作关键词移除。
  { role: "总结摘要", expect: "deepseek-v4-flash:free", cohort: "摘要（任意能力）" },
  ...chatRoles.map((role) => ({ role, expect: "deepseek-v4-flash:free", cohort: "闲聊（任意能力）" })),
];

const results = CASES.map((sample) => {
  const output = selectAutoAssignment({
    role: sample.role,
    instances: INSTANCES,
    usedByProvider: {},
    usedByModel: {},
    priceOf: (model) => PRICES[model] ?? null,
  });
  const actual = output.selection?.model ?? null;
  return { ...sample, actual, ok: actual === sample.expect, reasons: output.assignmentReason };
});

const correct = results.filter((row) => row.ok).length;
const accuracy = correct / results.length;

describe("评测 · 角色→模型标注样本（36 条）", () => {
  it("每条样本都必须选出模型，不允许空结果", () => {
    const empty = results.filter((row) => row.actual === null).map((row) => row.role);
    expect(empty).toEqual([]);
  });

  it(`准确率 ${correct}/${results.length}（${(accuracy * 100).toFixed(1)}%）必须 100%（CEO 修正后 36/36）`, () => {
    expect(accuracy).toBe(1);
  });

  it("逐条结果可查（失败样本带实际选型与命中原因）", () => {
    const wrong = results.filter((row) => !row.ok);
    if (wrong.length) {
      console.log(`\n[auto-assign eval] ${correct}/${results.length} = ${(accuracy * 100).toFixed(1)}%`);
      console.table(wrong.map((row) => ({
        角色: row.role, 期望: row.expect, 实际: row.actual, 命中: row.reasons.join(","),
      })));
    }
    expect(results).toHaveLength(36);
  });
});
