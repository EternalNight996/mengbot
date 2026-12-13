import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(join(import.meta.dirname, "account.html"), "utf8");

describe("the Cloud account page", () => {
  it("is one signed-in dashboard with a panel for each account area", () => {
    for (const id of ["panel-overview", "panel-orders", "panel-devices", "panel-security", "panel-profile"]) expect(html).toContain(`id="${id}"`);
    for (const id of ["orderList", "deviceList", "sessionList", "historyList"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('data-panel="orders"');
  });

  it("keeps code and password login as separate modes, not one stacked form", () => {
    expect(html).toContain('data-login-mode="code"');
    expect(html).toContain('data-login-mode="password"');
    expect(html).toContain('id="passwordBox"');
    expect((html.match(/data-login-mode=/g) || []).length).toBe(2);
  });

  it("returns to the page the link asked for, under either parameter name", () => {
    // ?next= 是契约；?redirect= 是早期 Cloud 链接用的名字（cloud.mengbot.com.cn 的 /account）。
    // 只改名不改白名单：两者都必须过同一份 *.mengbot.com.cn 校验，才不会有开放重定向。
    expect(html).toContain('params.get("next") || params.get("redirect")');
    expect(html).toContain("mengbot\\.com\\.cn");
  });

  it("renders API data as text, not as interpolated HTML", () => {
    expect(html).not.toContain("innerHTML");
  });

  it("sends subscription purchases to the subscribe page, never the retired pay root", () => {
    expect(html).not.toContain("https://pay.mengbot.com.cn/");
    expect(html).toContain('href="/subscribe"');
  });

  it("sends a seat purchase straight to the pay unlock page, without a second storefront hop", () => {
    // 一个购买动作只跳一次。cloud.mengbot.com.cn 的 /subscribe?view=unlock 是同一批档位表的第二份副本
    // （views.unlock），从账号页进去还要再点一次「购买解锁码」才到 /unlock —— 那就是重复的一跳。
    expect(html).not.toContain("/subscribe?view=unlock'");
    expect(html).toContain("PAY_ORIGIN + '/unlock'");
    expect(html).toContain('id="unlockMoreLink"');
  });

  it("offers the buyout tiers (employee seats), not only the subscription", () => {
    expect(html).toContain('id="unlockList"');
    // 必须指向 pay 源站：cloud 主机的 /unlock 由 Cloud 应用接管，同源相对路径会开到错误页面。
    expect(html).toContain("pay.mengbot.com.cn");
    expect(html).toContain("PAY_ORIGIN + '/unlock?sku='");
    // 只用同一次点击能落地的入口：/subscribe?view=unlock 只剩「看全部解锁档」的兜底 href，
    // 运行时会被改写到 PAY_ORIGIN + '/unlock'，不再经过 Cloud 域名下的订阅页。
    expect(html).toContain('id="unlockMoreLink"');
    expect(html).toContain("moreUnlocks.href = PAY_ORIGIN + '/unlock'");
    // 档位表只有一份（契约 UNLOCK_SKUS，由 /api/auth/plan 下发）：卡片按 data.unlocks 渲染，不另存价目表。
    expect(html).toContain("data.unlocks");
  });

  it("takes the higher of the subscription seats and the buyout seats", () => {
    expect(html).toContain("subBots");
    expect(html).toContain("unlockBots");
    expect(html).not.toContain("订阅后不限");
  });

  it("lets a signed-in account set its first password, then change it", () => {
    expect(html).toContain('id="passwordSection"');
    expect(html).toContain('id="passwordSetBox"');
    expect(html).toContain('id="passwordChangeBox"');
    expect(html).toContain("request('/api/auth/password')");
    expect(html).toContain("body.oldPassword");
    // 只用验证码登录过的账号没有当前密码：给一条邮箱验证码重设的路，而不是让人卡在旧密码上。
    expect(html).toContain("beginPasswordReset()");
    expect(html).toContain("openReset()");
  });

  it("nudges a person who has no password yet, from the overview", () => {
    expect(html).toContain('id="passwordBanner"');
    expect(html).toContain('data-jump="security"');
  });
});
