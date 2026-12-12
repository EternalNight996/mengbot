import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(join(import.meta.dirname, "subscribe.html"), "utf8");

describe("the subscribe page", () => {
  it("opens the unlock purchase in the one buy page instead of a second storefront", () => {
    // 解锁卡点下去必须直达 /unlock（弹窗），不能整页 location.href 到另一份档位表相同的页面：
    // 那会让「买席位」变成「先跳订阅页、再点一次购买解锁码」的两次点击。
    expect(html).not.toContain("location.href = '/unlock'");
    expect(html).toContain("function openUnlock(sku)");
    expect(html).toContain("openUnlock(btn.getAttribute('data-unlock'))");
  });

  it("carries the chosen tier and the merchant into the popup", () => {
    expect(html).toContain("query.set('product', 'unlock')");
    expect(html).toContain("if (sku) query.set('sku', sku)");
    expect(html).toContain("if (merchant) query.set('merchant', merchant)");
    // 弹窗被浏览器拦下时退回同页跳转，仍然只落到这一个购买页。
    expect(html).toContain("if (!popup) location.href = url");
  });
});
