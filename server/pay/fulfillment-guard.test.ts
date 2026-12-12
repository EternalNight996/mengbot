// 防回归：这四条链路被"整份 server.ts 覆盖"弄丢过两次（2026-11-16），用源码断言锁住。
// 这不是单元测试，而是发版前的保险丝：分支不在了就直接红。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const here = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const server = readFileSync(join(here, "server.ts"), "utf8");
const creditFulfillment = readFileSync(join(here, "credit-fulfillment.ts"), "utf8");
const cloudDesktop = readFileSync(join(here, "cloud-desktop.ts"), "utf8");
const contracts = readFileSync(join(here, "../../packages/contracts/src/index.ts"), "utf8");
const provider = readFileSync(join(here, "providers/tencent-cvd.ts"), "utf8");

describe("下单入口：五种 kind 都要认", () => {
  it("web /api/order 的 kind 解析包含 addon / seat / credit", () => {
    expect(server).toContain('body.kind === "addon" ? "addon"');
    expect(server).toContain('body.kind === "seat" ? "seat"');
    expect(server).toContain('body.kind === "credit" ? "credit"');
      });

  it("web 路由把 seats 透传给 createOrder", () => {
    expect(server).toMatch(/Number\(body\.seats \?\? 1\)|Number\(\(body as \{ seats\?: number \}\)\.seats \?\? 1\)/);
  });
});

describe("支付后履约：四种 kind 都要发货", () => {
  it("加购走 CLOUD_ADDON_SKUS 并开实例", () => {
    expect(server).toContain("CLOUD_ADDON_SKUS[order.sku]");
    expect(server).toContain("云电脑待人工开通");
  });
  it("席位写 team_seats", () => {
    expect(server).toContain("TEAM_SEAT_SKUS[order.sku]");
    expect(server).toContain("insert into team_seats");
  });
  it("点数包走 outbox 送到网关，不再只写本地 credit_ledger", () => {
    expect(creditFulfillment).toContain("CREDIT_PACKS[order.sku]");
    expect(server).toContain("enqueueCreditPack(order)");
    expect(server).toContain("enqueueCreditPackFulfillment(pool, order)");
    expect(server).not.toContain('"pack", order.id');
  });
  it("订阅按实付金额写发点 outbox，不再使用档位固定表", () => {
    expect(server).toContain("enqueuePlanCreditFulfillment(pool, order)");
    expect(server).toContain("planCreditsForPlan(plan, order.priceFen)");
    expect(server).toContain("processCreditFulfillments(pool");
    expect(server).not.toContain("const PLAN_CREDITS");
  });
  it("云电脑不随订阅赠送：订阅路径不调用开通，只有加购才开", () => {
    expect(server).not.toContain("subscriptionGrantsDesktop");
    expect(server).not.toContain('|| "pro,max"');
    expect(cloudDesktop).not.toContain('|| "pro,max"');
  });
  it("账户页点数优先读网关余额，读不到回退本地账本", () => {
    expect(server).toContain("fetchGatewayCredits");
    expect(server).toContain('source: "gateway"');
    expect(server).toContain('source: "local"');
  });
});

describe("后台确认：非订阅不发买断码", () => {
  it("addon/seat/credit 直接走 afterOrderPaid", () => {
    expect(server).toMatch(/order\.kind === "addon" \|\| order\.kind === "seat" \|\| order\.kind === "credit"/);
  });
  it("铸码只对 unlock", () => {
    expect(server).toContain('order.kind === "unlock" ? (order.code ?? mintUnlockCode');
  });
});

describe("价格目录齐全", () => {
  it("云电脑四档", () => {
    for (const sku of ["cloud-40h", "cloud-160h", "cloud-7x24-4c8g", "cloud-7x24-8c16g"]) {
      expect(contracts).toContain('"' + sku + '"');
    }
  });
  it("席位四档与点数三档", () => {
    for (const sku of ["seat-team-shared", "seat-team-shared-year", "seat-team-dedicated", "seat-team-dedicated-year"]) {
      expect(contracts).toContain('"' + sku + '"');
    }
    for (const sku of ["credit-2k", "credit-7k", "credit-22k"]) {
      expect(contracts).toContain('"' + sku + '"');
    }
  });
});

describe("腾讯云适配器：关键契约不变", () => {
  it("版本与动作名", () => {
    expect(provider).toContain('"2020-11-04"');
    for (const action of ["CreateInstances", "DescribeInstances", "StartInstances", "StopInstances", "TerminateInstances"]) {
      expect(provider).toContain('"' + action + '"');
    }
  });
  it("停/启/销毁用 InstanceIds（写错会静默失败并继续计费）", () => {
    expect(provider).not.toContain("DesktopIds");
    expect(provider).toContain("InstanceIds: [externalId]");
  });
  it("未绑定用户时返回 needsBind 而不是抛错", () => {
    expect(provider).toContain("needsBind");
  });
});
