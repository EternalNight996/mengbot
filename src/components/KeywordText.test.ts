import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { t } from "@/lib/i18n";
import { KeywordText } from "./KeywordText";
import { MentionText } from "./MentionText";

const html = (text: string) => renderToStaticMarkup(createElement(KeywordText, { text }));

describe("KeywordText pill tokens", () => {
  it("renders a known plugin as a friendly amber pill while keeping the canonical token in the tooltip", () => {
    const markup = html("#jianying 列出我的剪映草稿");
    expect(markup).toContain('data-keyword-pill="plugin"');
    expect(markup).toContain("keyword-pill-plugin");
    expect(markup).toContain('data-keyword-name="jianying"');
    expect(markup).toContain(`>${t("videoAssembly.app.jianying.name")}<`);
    expect(markup).toContain("列出我的剪映草稿");
    expect(markup).toContain("#jianying");
    expect(markup).not.toContain(">#jianying<");
  });

  it("renders unknown plugins with their raw #name and skills as violet pills", () => {
    const plugin = html("#novel 写点什么");
    expect(plugin).toContain('data-keyword-pill="plugin"');
    expect(plugin).toContain(">#novel<");
    const skill = html("use /video-edit now");
    expect(skill).toContain('data-keyword-pill="skill"');
    expect(skill).toContain("keyword-pill-skill");
    expect(skill).toContain(">video-edit<");
  });

  it("leaves code blocks plain", () => {
    const markup = html("```\n#jianying\n```\n#jianying");
    expect(markup).toContain("```\n#jianying\n```");
    expect(markup.match(/data-keyword-pill="plugin"/g)).toHaveLength(1);
  });

  it("keeps the composer mirror text-exact while sent text (keywords mode) uses the pill", () => {
    const mirror = renderToStaticMarkup(createElement(MentionText, { text: "#jianying hi", peers: [], plugins: [{ name: "jianying" }] }));
    expect(mirror).toContain('data-composer-token="plugin"');
    expect(mirror).toContain(">#jianying<");
    expect(mirror).not.toContain("data-keyword-pill");
    const sent = renderToStaticMarkup(createElement(MentionText, { text: "#jianying hi", peers: [], keywords: true }));
    expect(sent).toContain('data-keyword-pill="plugin"');
    expect(sent).not.toContain('data-composer-token="plugin"');
  });
});
