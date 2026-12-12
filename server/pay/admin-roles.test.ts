import { describe, expect, it } from "vitest";

import {
  canActOn,
  canAssignRole,
  countSystem007,
  guardAdminPatch,
  isSole007,
  needsPasswordChange,
  passwordChangeRequired,
  roleOptions,
  SYSTEM_007_ROLE,
  adminRank,
} from "./admin-roles.ts";
import { ADMIN_ROLES, ADMIN_ROLE_LABELS, adminAllows, adminPermissionFor, scopeAllows } from "./permissions.ts";

const boss = { id: "adm_007", email: "007@mengbot.com.cn", role: SYSTEM_007_ROLE };
const superAdmin = { id: "adm_super", email: "super@mengbot.com.cn", role: "super_admin" };
const admin = { id: "adm_admin", email: "admin@mengbot.com.cn", role: "admin" };
const ops = { id: "adm_ops", email: "ops@mengbot.com.cn", role: "ops" };
const support = { id: "adm_support", email: "support@mengbot.com.cn", role: "support" };

describe("角色等级与 007", () => {
  it("007 排在超级管理员之上，且是唯一账号名", () => {
    expect(ADMIN_ROLES[0]).toBe(SYSTEM_007_ROLE);
    expect(ADMIN_ROLE_LABELS[SYSTEM_007_ROLE]).toBe("007");
    expect(adminRank(SYSTEM_007_ROLE)).toBeGreaterThan(adminRank("super_admin"));
    expect(adminRank("super_admin")).toBeGreaterThan(adminRank("admin"));
    expect(adminRank("admin")).toBeGreaterThan(adminRank("ops"));
    expect(adminRank("ops")).toBeGreaterThan(adminRank("support"));
    expect(adminRank("support")).toBeGreaterThan(adminRank("merchant"));
    // tpl_ 模板角色没有内置等级，按 0 处理。
    expect(adminRank("tpl_abc")).toBe(0);
  });

  it("007 的策略是全量，且不受板块 scopes 限制", async () => {
    expect(await adminAllows(SYSTEM_007_ROLE, "admins", "write")).toBe(true);
    expect(await adminAllows(SYSTEM_007_ROLE, "settings", "write")).toBe(true);
    expect(await adminAllows(SYSTEM_007_ROLE, "ads", "write")).toBe(true);
    expect(scopeAllows(SYSTEM_007_ROLE, ["orders"], "settings")).toBe(true);
  });

  it("007 唯一：按现有角色统计", () => {
    expect(countSystem007([SYSTEM_007_ROLE, "super_admin"])).toBe(1);
    expect(isSole007([SYSTEM_007_ROLE, "super_admin", "ops"])).toBe(true);
    expect(isSole007([SYSTEM_007_ROLE, SYSTEM_007_ROLE])).toBe(false);
    expect(isSole007(["super_admin"])).toBe(false);
  });
});

describe("广告配置板块（ads）", () => {
  it("运营可写、客服只读、商户没有", async () => {
    expect(await adminAllows("admin", "ads", "write")).toBe(true);
    expect(await adminAllows("ops", "ads", "write")).toBe(true);
    expect(await adminAllows("support", "ads", "read")).toBe(true);
    expect(await adminAllows("support", "ads", "write")).toBe(false);
    expect(await adminAllows("merchant", "ads", "read")).toBe(false);
    expect(adminPermissionFor("GET", "/api/admin/ads")).toEqual({ resource: "ads", action: "read" });
    expect(adminPermissionFor("PUT", "/api/admin/ads")).toEqual({ resource: "ads", action: "write" });
  });
});

describe("canActOn：谁能对谁做什么", () => {
  it("不能禁用自己", () => {
    for (const self of [boss, superAdmin, admin, ops, support]) {
      const decision = canActOn(self, self, "disable");
      expect(decision.allowed).toBe(false);
      expect(decision.code).toBe("self");
      expect(canActOn(self, { ...self }, "role").code).toBe("self");
    }
  });

  it("不能对同级账号执行敏感操作", () => {
    const other = { ...superAdmin, id: "adm_super2", email: "super2@mengbot.com.cn" };
    for (const action of ["disable", "role", "delete"] as const) {
      const decision = canActOn(superAdmin, other, action);
      expect(decision.allowed).toBe(false);
      expect(decision.code).toBe("same_level");
    }
    expect(canActOn(ops, { id: "adm_ops2", role: "ops" }, "disable").code).toBe("same_level");
  });

  it("不能对更高级别的账号执行敏感操作", () => {
    expect(canActOn(admin, superAdmin, "disable").code).toBe("higher_level");
    expect(canActOn(superAdmin, boss, "role").code).toBe("higher_level");
    expect(canActOn(support, ops, "delete").code).toBe("higher_level");
  });

  it("007 可以管超级管理员及以下", () => {
    for (const action of ["disable", "role", "delete"] as const) {
      expect(canActOn(boss, superAdmin, action).allowed).toBe(true);
      expect(canActOn(boss, admin, action).allowed).toBe(true);
      expect(canActOn(boss, support, action).allowed).toBe(true);
    }
  });

  it("超级管理员改不了 007", () => {
    const decision = canActOn(superAdmin, boss, "role");
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("higher_level");
    expect(decision.error).toContain("007");
  });

  it("等级更低的角色动不了别人，模板角色也动不了", () => {
    expect(canActOn(ops, admin, "disable").code).toBe("higher_level");
    expect(canActOn(support, { id: "adm_tpl", role: "tpl_abc" }, "disable").allowed).toBe(false);
    expect(canActOn({ role: "tpl_abc" }, support, "disable").code).toBe("unknown_actor");
  });
});

describe("roleOptions / canAssignRole：授予不能越级", () => {
  it("只能授予等级更低的内置角色，007 永远不在选项里", () => {
    expect(roleOptions(superAdmin)).toEqual(["admin", "ops", "support", "merchant"]);
    expect(roleOptions(boss)).toEqual(["super_admin", "admin", "ops", "support", "merchant"]);
    expect(roleOptions(admin)).toEqual(["ops", "support", "merchant"]);
    expect(roleOptions(support)).toEqual(["merchant"]);
    expect(roleOptions({ role: "tpl_x" })).toEqual([]);
    expect(roleOptions(superAdmin)).not.toContain(SYSTEM_007_ROLE);
  });

  it("不能把账号改成同级或更高级别", () => {
    expect(canAssignRole(superAdmin, "super_admin").code).toBe("role_not_grantable");
    expect(canAssignRole(admin, "admin").code).toBe("role_not_grantable");
    expect(canAssignRole(admin, "super_admin").code).toBe("role_not_grantable");
    expect(canAssignRole(ops, "bogus").code).toBe("role_not_grantable");
  });

  it("下级角色可以授予，007 可以把超管再授出去", () => {
    expect(canAssignRole(superAdmin, "ops").allowed).toBe(true);
    expect(canAssignRole(admin, "support").allowed).toBe(true);
    expect(canAssignRole(boss, "super_admin").allowed).toBe(true);
  });

  it("已有 007 时不可再授予，没有 007 时也不许后台授予", () => {
    const withBoss = [SYSTEM_007_ROLE, "super_admin", "ops"];
    expect(canAssignRole(boss, SYSTEM_007_ROLE, { takenRoles: withBoss }).code).toBe("system_007_exists");
    expect(canAssignRole(superAdmin, SYSTEM_007_ROLE, { takenRoles: withBoss }).code).toBe("system_007_exists");
    expect(canAssignRole(superAdmin, SYSTEM_007_ROLE, { takenRoles: ["super_admin"] }).code).toBe("role_not_grantable");
  });
});

describe("guardAdminPatch：PUT /api/admin/admins 的总判定", () => {
  it("禁用自己直接被拒", () => {
    const decision = guardAdminPatch(superAdmin, superAdmin, { disabled: true });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("self");
  });

  it("管理员改不了超管的角色，也禁用不了超管", () => {
    expect(guardAdminPatch(admin, superAdmin, { role: "ops" }).code).toBe("higher_level");
    expect(guardAdminPatch(admin, superAdmin, { disabled: true }).code).toBe("higher_level");
    expect(guardAdminPatch(superAdmin, boss, { disabled: true }).code).toBe("higher_level");
  });

  it("改角色还要过授予规则：管理员可以把客服升成运营，不能升成管理员", () => {
    expect(guardAdminPatch(admin, support, { role: "ops" }).allowed).toBe(true);
    expect(guardAdminPatch(admin, support, { role: "admin" }).code).toBe("role_not_grantable");
    expect(guardAdminPatch(admin, support, { role: "super_admin" }).code).toBe("role_not_grantable");
  });

  it("原样回传未变的角色不算敏感操作", () => {
    expect(guardAdminPatch(superAdmin, ops, { role: "ops" }).allowed).toBe(true);
    expect(guardAdminPatch(superAdmin, ops, {}).allowed).toBe(true);
  });

  it("007 能改超管的角色与状态", () => {
    expect(guardAdminPatch(boss, superAdmin, { role: "admin", disabled: false }).allowed).toBe(true);
    expect(guardAdminPatch(boss, superAdmin, { disabled: true }).allowed).toBe(true);
  });
});

describe("导入账号的角色护栏", () => {
  it("客服不能借 users/import 授予自己同级或更高角色", () => {
    expect(canAssignRole(support, "super_admin", { takenRoles: [] }).allowed).toBe(false);
    expect(canAssignRole(support, "support", { takenRoles: [] }).allowed).toBe(false);
    expect(canAssignRole(support, "ops", { takenRoles: [] }).allowed).toBe(false);
    // 商户是它唯一能授予的（而且 import 路由本身会拒绝，要求走管理员页绑定商户）。
    expect(canAssignRole(support, "merchant", { takenRoles: [] }).allowed).toBe(true);
  });

  it("超管不能造第二个超管/007，但可以授 admin", () => {
    expect(canAssignRole(superAdmin, "super_admin", { takenRoles: ["super_admin"] }).allowed).toBe(false);
    expect(canAssignRole(superAdmin, "system_007", { takenRoles: [] }).allowed).toBe(false);
    expect(canAssignRole(superAdmin, "admin", { takenRoles: ["super_admin"] }).allowed).toBe(true);
    expect(canAssignRole(boss, "super_admin", { takenRoles: [] }).allowed).toBe(true);
  });
});

describe("needsPasswordChange", () => {
  it("只有明确为 true 才要求改密", () => {
    expect(needsPasswordChange(true)).toBe(true);
    expect(needsPasswordChange(false)).toBe(false);
    expect(needsPasswordChange(null)).toBe(false);
    expect(needsPasswordChange(undefined)).toBe(false);
  });
});

describe("passwordChangeRequired", () => {
  it("改密期间除改密/退出外的路由全部拦截", () => {
    const actor = { mustChangePassword: true };
    expect(passwordChangeRequired(actor, "/api/admin/password")).toBe(false);
    expect(passwordChangeRequired(actor, "/api/admin/logout")).toBe(false);
    expect(passwordChangeRequired(actor, "/api/admin/orders")).toBe(true);
    expect(passwordChangeRequired(actor, "/api/admin/orders?page=1")).toBe(true);
    expect(passwordChangeRequired(actor, "/api/admin/password/../orders")).toBe(true);
  });

  it("没有标记或没有 actor 时不拦", () => {
    expect(passwordChangeRequired({ mustChangePassword: false }, "/api/admin/orders")).toBe(false);
    expect(passwordChangeRequired(null, "/api/admin/orders")).toBe(false);
  });
});
