// 员工模板包：把投稿里的“岗位定位 + 一句话简介 + 提示词正文 + 来源仓库”生成商城可直接安装的
// BotMRR Markdown（botmrr: 1）。包格式的硬约束由 shared/package-format.ts 校验：
// 每个 playbook 的 instructions ≤ 24000 字符，这里按段落切分，不截断正文。

export interface StaffPackageInput {
  id: string;
  name: string;
  position: string;
  summary: string;
  category: string;
  tags: string[];
  prompt: string;
  sourceRepo: string;
  sourceUrl?: string;
  qualityNote?: string;
}

const MAX_PLAYBOOK_CHARS = 23_000;

/** YAML 双引号标量与 JSON 字符串同义；用它避免中文、冒号、引号把 frontmatter 写坏。 */
function q(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}

function oneLine(value: string, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 按段落切分正文，每段不超过上限；超长单段再按字符硬切。 */
export function splitInstructions(prompt: string, max = MAX_PLAYBOOK_CHARS): string[] {
  const text = String(prompt ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return [""];
  const paragraphs = text.split(/\n{2,}/);
  const parts: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) parts.push(current.trimEnd());
    current = "";
  };
  for (const paragraph of paragraphs) {
    const next = current ? current + "\n\n" + paragraph : paragraph;
    if (Array.from(next).length <= max) {
      current = next;
      continue;
    }
    push();
    if (Array.from(paragraph).length <= max) {
      current = paragraph;
      continue;
    }
    const chars = Array.from(paragraph);
    for (let offset = 0; offset < chars.length; offset += max) {
      parts.push(chars.slice(offset, offset + max).join(""));
    }
  }
  push();
  return parts.length ? parts : [""];
}

function block(value: string, spaces = 6): string {
  const pad = " ".repeat(spaces);
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => (line ? pad + line : ""))
    .join("\n");
}

/** 生成一份可安装的员工模板包。正文分片成多个 playbook，全部挂到同一个员工身上。 */
export function staffPackageMarkdown(input: StaffPackageInput): string {
  const parts = splitInstructions(input.prompt);
  const playbookKeys = parts.map((_, index) => (index === 0 ? "main" : "part-" + (index + 1)));
  const owner = String(input.sourceRepo || "").split("/")[0] || "MengBot";
  const sourceUrl = input.sourceUrl || (input.sourceRepo ? "https://github.com/" + input.sourceRepo : "");
  const description = oneLine(input.summary, 4_000);
  const title = oneLine(input.position, 200);
  const tags = input.tags.filter(Boolean).slice(0, 12);

  const lines: string[] = [];
  lines.push("---");
  lines.push("botmrr: 1");
  lines.push("id: " + q(input.id));
  lines.push("release: " + q("1.0.0"));
  lines.push("name: " + q(input.name));
  lines.push("tagline: " + q(oneLine(input.position, 160)));
  lines.push("summary: " + q(description));
  lines.push("category: " + q(input.category));
  lines.push("author:");
  lines.push("  name: " + q(owner));
  if (sourceUrl) lines.push("  url: " + q(sourceUrl));
  // 不替来源仓库声明许可证；诚实写“未声明”，安装页会照实显示。
  lines.push("license: " + q("未声明（来源仓库）"));
  lines.push("tags: [" + tags.map(q).join(", ") + "]");
  lines.push("outcomes: [" + q(oneLine(title + "：" + description, 240)) + "]");
  lines.push("setupMinutes: 2");
  lines.push("requirements:");
  lines.push("  apps: []");
  lines.push("  capabilities: [\"agents\"]");
  lines.push("  platforms: [\"any\"]");
  lines.push("agents:");
  lines.push("  - key: " + q(input.id));
  lines.push("    name: " + q(input.name));
  lines.push("    title: " + q(title));
  lines.push("    description: " + q(description));
  lines.push("    appearance:");
  lines.push("      color: \"blue\"");
  lines.push("      mascotExpression: \"curious\"");
  lines.push("    playbooks: [" + playbookKeys.map(q).join(", ") + "]");
  lines.push("playbooks:");
  parts.forEach((part, index) => {
    lines.push("  - key: " + q(playbookKeys[index]));
    lines.push("    name: " + q(index === 0 ? "岗位提示词" : "岗位提示词（续 " + (index + 1) + "）"));
    lines.push("    summary: " + q(oneLine(description || title, 300)));
    lines.push("    triggers: [" + [input.name, title, input.sourceRepo].filter(Boolean).map((v) => q(oneLine(v, 100))).join(", ") + "]");
    lines.push("    instructions: |-");
    lines.push(block(part));
  });
  lines.push("---");
  lines.push("");
  lines.push("## Activation");
  lines.push("");
  lines.push("当用户需要「" + title + "」这类判断，或明确点名「" + input.name + "」时启用。");
  lines.push("");
  lines.push("## Mission");
  lines.push("");
  lines.push(description || title);
  lines.push("");
  lines.push("## Outcomes");
  lines.push("");
  lines.push("- 给出可执行的判断与下一步，而不是人物生平介绍。");
  lines.push("- 说明依据与边界；不确定处直接说不确定。");
  lines.push("");
  lines.push("## Connections");
  lines.push("");
  lines.push("无必需的外部连接；需要时由使用者按任务自行授权。");
  lines.push("");
  lines.push("## Team");
  lines.push("");
  lines.push("单人员工模板，不包含团队。");
  lines.push("");
  lines.push("## Chief of Staff");
  lines.push("");
  lines.push("不设 Chief of Staff。");
  lines.push("");
  lines.push("## Completion rule");
  lines.push("");
  lines.push("回答完成、或信息不足需要使用者补充时结束；不代替使用者做不可逆决定。");
  lines.push("");
  lines.push("> 来源：" + (input.sourceRepo || "未注明") + "。质量标注：" + (input.qualityNote || "未评分") + "。提示词正文由来源仓库的 SKILL.md 转成员工岗位提示词，未做验收或效果复评。");
  lines.push("");
  return lines.join("\n");
}
