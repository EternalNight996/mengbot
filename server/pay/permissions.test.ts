import { describe, expect, it } from "vitest";

import { adminAllows, adminPermissionFor, normalizeScopes, scopeAllows } from "./permissions.ts";

describe("scopeAllows", () => {
  it("super_admin 始终全量", () => {
    expect(scopeAllows("super_admin", null, "settings")).toBe(true);
    expect(scopeAllows("super_admin", ["orders"], "settings")).toBe(true);
  });

  it("未配置 scopes 的账号回落到角色策略", () => {
    expect(scopeAllows("ops", null, "market")).toBe(true);
    expect(scopeAllows("ops", [], "settings")).toBe(true);
  });

  it("配了 scopes 就只能进列出的板块", () => {
    const scopes = ["orders", "promptmall"];
    expect(scopeAllows("ops", scopes, "orders")).toBe(true);
    expect(scopeAllows("ops", scopes, "promptmall")).toBe(true);
    expect(scopeAllows("ops", scopes, "settings")).toBe(false);
    expect(scopeAllows("support", scopes, "market")).toBe(false);
  });
});

describe("官网板块（leads / site）", () => {
  it("路由映射到对应资源与读写动作", () => {
    expect(adminPermissionFor("GET", "/api/admin/leads")).toEqual({ resource: "leads", action: "read" });
    expect(adminPermissionFor("PATCH", "/api/admin/leads/ld_1")).toEqual({ resource: "leads", action: "write" });
    expect(adminPermissionFor("GET", "/api/admin/leads/export.csv")).toEqual({ resource: "leads", action: "read" });
    expect(adminPermissionFor("GET", "/api/admin/site")).toEqual({ resource: "site", action: "read" });
    expect(adminPermissionFor("PUT", "/api/admin/site")).toEqual({ resource: "site", action: "write" });
  });

  it("客服能跟进线索、不能改官网联系信息", async () => {
    expect(await adminAllows("support", "leads", "read")).toBe(true);
    expect(await adminAllows("support", "leads", "write")).toBe(true);
    expect(await adminAllows("support", "site", "read")).toBe(true);
    expect(await adminAllows("support", "site", "write")).toBe(false);
  });

  it("运营只能看线索，管理员与超管全开，商户一律没有", async () => {
    expect(await adminAllows("ops", "leads", "read")).toBe(true);
    expect(await adminAllows("ops", "leads", "write")).toBe(false);
    expect(await adminAllows("admin", "leads", "write")).toBe(true);
    expect(await adminAllows("admin", "site", "write")).toBe(true);
    expect(await adminAllows("super_admin", "leads", "write")).toBe(true);
    expect(await adminAllows("merchant", "leads", "read")).toBe(false);
  });
});

describe("云桌面板块", () => {
  it("资源位独立：商户与客服都拿不到，运营/管理员可运维", async () => {
    expect(adminPermissionFor("GET", "/api/admin/cloud-desktops")).toEqual({ resource: "desktops", action: "read" });
    expect(adminPermissionFor("POST", "/api/admin/cloud-desktops/cd_1/suspend")).toEqual({ resource: "desktops", action: "write" });
    // 订阅的映射不受影响。
    expect(adminPermissionFor("GET", "/api/admin/subscriptions")).toEqual({ resource: "subscriptions", action: "read" });
    expect(await adminAllows("merchant", "desktops", "read")).toBe(false);
    expect(await adminAllows("merchant", "desktops", "write")).toBe(false);
    expect(await adminAllows("support", "desktops", "read")).toBe(false);
    expect(await adminAllows("ops", "desktops", "read")).toBe(true);
    expect(await adminAllows("ops", "desktops", "write")).toBe(true);
    expect(await adminAllows("admin", "desktops", "write")).toBe(true);
    expect(await adminAllows("super_admin", "desktops", "write")).toBe(true);
  });
});

describe("normalizeScopes", () => {
  it("只保留合法板块并去重", () => {
    expect(normalizeScopes(["orders", "orders", "bogus", " market "])).toEqual(["orders", "market"]);
  });

  it("非数组或全非法返回 null", () => {
    expect(normalizeScopes(undefined)).toBeNull();
    expect(normalizeScopes("orders")).toBeNull();
    expect(normalizeScopes(["nope"])).toBeNull();
  });
});
