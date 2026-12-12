import { describe, expect, it } from "vitest";
import { marketDocFallbackUrl, marketDocUrl, parseMarketDoc } from "./MarketEntryDialog";

describe("市场文档的地址", () => {
  it("只从市场自己的域名读", () => {
    expect(marketDocUrl("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md"))
      .toBe("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md");
    expect(marketDocUrl("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md"))
      .toBe("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md");
  });

  it("别家域名、明文 http、以及拿域名当后缀的一律不收", () => {
    expect(marketDocUrl("https://evil.example/files/x.md")).toBeNull();
    expect(marketDocUrl("http://market.mengbot.com.cn/files/x.md")).toBeNull();
    expect(marketDocUrl("https://market.mengbot.com.cn.evil.example/x.md")).toBeNull();
    expect(marketDocUrl("https://user:pw@market.mengbot.com.cn/files/x.md")).toBeNull();
    expect(marketDocUrl("")).toBeNull();
    expect(marketDocUrl(undefined)).toBeNull();
  });
});

describe("市场文档的解析", () => {
  it("拆出 frontmatter，正文原样留着", () => {
    const doc = parseMarketDoc("---\nname: ao-wf-003\ntagline: 一句话\nlicense: Apache-2.0\nsetupMinutes: 3\n---\n# 标题\n\n正文一段。");
    expect(doc.front).toMatchObject({ name: "ao-wf-003", tagline: "一句话", license: "Apache-2.0", setupMinutes: "3" });
    expect(doc.body).toBe("# 标题\n\n正文一段。");
  });

  it("没有 frontmatter 时整篇都是正文", () => {
    expect(parseMarketDoc("# 只有正文")).toEqual({ front: {}, body: "# 只有正文" });
  });

  it("空的文档不炸", () => {
    expect(parseMarketDoc("")).toEqual({ front: {}, body: "" });
  });

  it("falls back to the stand-by domain, same path, when the first one does not answer", () => {
    expect(marketDocFallbackUrl("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md"))
      .toBe("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md");
    expect(marketDocFallbackUrl("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md"))
      .toBe("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md");
    expect(marketDocFallbackUrl("https://evil.example/files/x.md")).toBeNull();
    expect(marketDocFallbackUrl(null)).toBeNull();
  });
});
