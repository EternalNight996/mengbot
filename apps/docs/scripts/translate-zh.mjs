import { readdirSync, readFileSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";

const SRC = "content/docs";
const DST = "content/docs-zh";
const KEY = process.env.DEEPSEEK_API_KEY;
if (!KEY) { console.error("missing DEEPSEEK_API_KEY"); process.exit(1); }

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".mdx") || name === "meta.json") out.push(p);
  }
  return out;
}

async function translate(text, kind) {
  const body = {
    model: "deepseek-chat",
    temperature: 0.2,
    messages: [
      { role: "system", content: "你是 MendBot 技术文档的简体中文译者。只输出译文本身，不要解释。严格保留：Markdown/MDX 结构、标题层级、代码块与行内代码、链接 URL、图片路径、组件标签与属性名、frontmatter 键名。术语表：agent=智能体，bot=机器人，Cloud=云端，connector=连接器，skill=技能，template=模板，workspace=工作区，tool=工具。" },
      { role: "user", content: kind === "json" ? "把下面 JSON 里 title 字段的值翻译成简体中文，保持 JSON 结构与键名不变，只输出 JSON：" + text : "把下面内容翻译成简体中文：\n\n" + text },
    ],
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + KEY },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json();
      return json.choices?.[0]?.message?.content?.trim() ?? "";
    }
    if (res.status === 429 || res.status >= 500) { await new Promise(r => setTimeout(r, 3000 * (attempt + 1))); continue; }
    throw new Error("API " + res.status + ": " + (await res.text()).slice(0, 200));
  }
  throw new Error("retries exhausted");
}

function chunks(text, size = 5000) {
  const parts = text.split(/\n\n/);
  const out = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + "\n\n" + p).length > size && cur) { out.push(cur); cur = p; }
    else cur = cur ? cur + "\n\n" + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

const files = walk(SRC);
let done = 0;
for (const file of files) {
  const rel = relative(SRC, file);
  const target = join(DST, rel);
  mkdirSync(dirname(target), { recursive: true });
  const source = readFileSync(file, "utf8");
  try {
    if (file.endsWith("meta.json")) {
      writeFileSync(target, await translate(source, "json") + "\n");
    } else {
      const match = /^---\n([\s\S]*?)\n---\n?/.exec(source);
      const fm = match ? match[1] : "";
      const bodyText = match ? source.slice(match[0].length) : source;
      // The front matter's title and description are translated on their own, so the rest can pass through as is.
      const titleLine = fm.match(/^title:\s*(.+)$/m);
      const descLine = fm.match(/^description:\s*(.+)$/m);
      let fmZh = fm;
      if (titleLine) {
        const t = await translate('{"title": ' + JSON.stringify(titleLine[1].replace(/^["']|["']$/g, "")) + "}", "json");
        const parsed = JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] ?? '{"title":""}');
        fmZh = fmZh.replace(titleLine[0], "title: " + JSON.stringify(parsed.title ?? ""));
      }
      if (descLine) {
        const d = await translate('{"description": ' + JSON.stringify(descLine[1].replace(/^["']|["']$/g, "")) + "}", "json");
        const parsed = JSON.parse(d.match(/\{[\s\S]*\}/)?.[0] ?? '{"description":""}');
        fmZh = fmZh.replace(descLine[0], "description: " + JSON.stringify(parsed.description ?? ""));
      }
      const bodyZhParts = [];
      for (const part of chunks(bodyText)) bodyZhParts.push(await translate(part, "mdx"));
      writeFileSync(target, "---\n" + fmZh + "\n---\n" + bodyZhParts.join("\n\n") + "\n");
    }
    done++;
    console.log("ok " + done + "/" + files.length + " " + rel);
  } catch (e) {
    console.error("FAIL " + rel + ": " + e.message);
  }
}
console.log("done " + done + "/" + files.length);
