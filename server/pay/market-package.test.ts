import { describe, expect, it } from "vitest";

import { parsePackageDocument } from "../../shared/package-format.ts";
import { parseSubmission } from "./market-submissions.ts";
import { staffPackageMarkdown, splitInstructions } from "./market-package.ts";

const base = {
  id: "laozi",
  name: "老子",
  position: "系统与减法顾问",
  summary: "用《道德经》的减法与反向视角，帮你看系统、做取舍。",
  category: "中国哲学",
  tags: ["中国哲学", "道家", "未评分"],
  prompt: "# 老子视角\n\n## 核心模型\n\n为学日益，为道日损。",
  sourceRepo: "nuwa-skills/laozi-skill",
  sourceUrl: "https://github.com/nuwa-skills/laozi-skill",
  qualityNote: "未评分",
};

describe("staff package", () => {
  it("generates a BotMRR package the app can parse", () => {
    const markdown = staffPackageMarkdown(base);
    const parsed = parsePackageDocument(markdown);
    expect(parsed.package.id).toBe("laozi");
    expect(parsed.package.name).toBe("老子");
    expect(parsed.package.agents).toHaveLength(1);
    expect(parsed.package.agents[0]?.title).toBe("系统与减法顾问");
    expect(parsed.package.playbooks?.[0]?.instructions).toContain("为道日损");
    expect(parsed.package.license).toBe("未声明（来源仓库）");
  });

  it("splits a long prompt into <= 23000-character playbooks without dropping text", () => {
    const prompt = Array.from({ length: 8 }, (_, index) => "段落" + index + "：" + "长".repeat(4_000)).join("\n\n");
    const parts = splitInstructions(prompt);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => Array.from(part).length <= 23_000)).toBe(true);
    expect(parts.join("\n\n").replace(/\s+/g, "")).toBe(prompt.replace(/\s+/g, ""));
  });
});

describe("staff submission schema", () => {
  it("accepts a 2-character staff title and normalizes quality/source", () => {
    const input = parseSubmission({
      type: "staff",
      title: "老子",
      summary: "用《道德经》的减法与反向视角，帮你看系统、做取舍。",
      status: "pending",
      payload: {
        id: "laozi",
        category: "中国哲学",
        detail: "岗位定位：系统与减法顾问；来源：nuwa-skills/laozi-skill。",
        role: "系统与减法顾问",
        prompt: "提示词正文",
        sourceRepo: "nuwa-skills/laozi-skill",
        quality: "A",
      },
    });
    expect(input.status).toBe("pending");
    expect(input.sourceKey).toBe("nuwa-skills/laozi-skill");
    expect(input.payload.quality).toBe("A");
    expect(input.payload.qualityNote).toBe("A级");
    expect(input.payload.position).toBe("系统与减法顾问");
  });

  it("saves a draft without summary, detail or prompt", () => {
    const input = parseSubmission({
      type: "staff",
      title: "草稿",
      status: "draft",
      payload: { id: "draft-one", category: "中国哲学" },
    });
    expect(input.status).toBe("draft");
    expect(input.summary).toBe("");
  });

  it("refuses a pending staff submission without a prompt", () => {
    expect(() => parseSubmission({
      type: "staff",
      title: "老子",
      summary: "用《道德经》的减法与反向视角，帮你看系统、做取舍。",
      status: "pending",
      payload: {
        id: "laozi",
        category: "中国哲学",
        detail: "岗位定位：系统与减法顾问；来源：nuwa-skills/laozi-skill。",
        role: "系统与减法顾问",
        sourceRepo: "nuwa-skills/laozi-skill",
      },
    })).toThrow("请填写提示词正文");
  });
});
