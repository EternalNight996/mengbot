import { describe, expect, it } from "vitest";
import { AD_SURFACES, AdSettingsError, defaultAdSettings, mergeAdSettings, viewAdSettings } from "./ads.ts";

describe("右下角弹窗广告配置", () => {
  it("三个位置各自独立，默认全关", () => {
    const base = defaultAdSettings();
    expect(AD_SURFACES).toEqual(["market", "mall", "site"]);
    for (const surface of AD_SURFACES) expect(base[surface].enabled).toBe(false);
    const next = mergeAdSettings(base, { market: { enabled: true, title: "春季上新", body: "全场 8 折" } });
    expect(next.market.enabled).toBe(true);
    expect(next.mall.enabled).toBe(false);
    expect(next.site.enabled).toBe(false);
  });

  it("只改传上来的那块，别的保持原样", () => {
    const once = mergeAdSettings(defaultAdSettings(), { site: { enabled: true, title: "官网公告" } });
    const twice = mergeAdSettings(once, { mall: { enabled: true, body: "开箱有礼" } });
    expect(twice.site.title).toBe("官网公告");
    expect(twice.mall.body).toBe("开箱有礼");
  });

  it("拒绝 javascript: 与 data: 这类地址", () => {
    expect(() => mergeAdSettings(defaultAdSettings(), { site: { enabled: true, title: "x", linkUrl: "javascript:alert(1)" } }))
      .toThrow(AdSettingsError);
    expect(() => mergeAdSettings(defaultAdSettings(), { site: { enabled: true, title: "x", imageUrl: "data:image/png;base64,AA" } }))
      .toThrow(AdSettingsError);
    const ok = mergeAdSettings(defaultAdSettings(), { site: { enabled: true, title: "x", linkUrl: "https://mengbot.com.cn/buy" } });
    expect(ok.site.linkUrl).toBe("https://mengbot.com.cn/buy");
  });

  it("开启却没有标题和正文时拒绝，避免空弹窗", () => {
    expect(() => mergeAdSettings(defaultAdSettings(), { market: { enabled: true } })).toThrow(/标题或正文/);
  });

  it("延时钳在 0–60 秒，长度截断", () => {
    const next = mergeAdSettings(defaultAdSettings(), { mall: { enabled: true, title: "t", delaySeconds: 999 } });
    expect(next.mall.delaySeconds).toBe(60);
    const negative = mergeAdSettings(next, { mall: { delaySeconds: -5 } });
    expect(negative.mall.delaySeconds).toBe(0);
  });

  it("给浏览器的形状带上三个位置的中文名", () => {
    const view = viewAdSettings(defaultAdSettings());
    expect(view.surfaces.map((entry) => entry.label)).toEqual(["商城", "开箱商城", "官方网"]);
  });
});
