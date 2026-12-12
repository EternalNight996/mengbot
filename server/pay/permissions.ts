// Casbin RBAC for the management console. Policies are code (reviewed like code, not editable by a compromised
// session); who holds a role lives in admin_users. Every /api/admin request is checked against (role, resource, action).
import { newEnforcer, newModelFromString, type Enforcer } from "casbin";

export type AdminRole = "system_007" | "super_admin" | "admin" | "ops" | "support" | "merchant";

/** 顺序就是后台下拉与角色矩阵的展示顺序：等级从高到低。 */
export const ADMIN_ROLES: AdminRole[] = ["system_007", "super_admin", "admin", "ops", "support", "merchant"];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  system_007: "007",
  super_admin: "超级管理员",
  admin: "管理员",
  ops: "运营",
  support: "客服",
  merchant: "商户",
};

/**
 * 角色等级：数值越大权限越高。账号页的护栏（不能动同级 / 上级、不能越级授予）只认这一份，
 * 别处不许再写第二套等级表。未列出的角色（如 tpl_ 模板角色）等级为 0。
 */
export const ADMIN_ROLE_RANK: Record<AdminRole, number> = {
  system_007: 100,
  super_admin: 80,
  admin: 60,
  ops: 40,
  support: 20,
  merchant: 10,
};

/** 未知角色（含 tpl_ 模板角色）返回 0：比任何内置角色都低，动不了内置角色的账号。 */
export function adminRoleRank(role: string): number {
  return (ADMIN_ROLE_RANK as Record<string, number>)[role] ?? 0;
}

/**
 * 目标账号的等级：模板角色（tpl_）是超管分配的自定义角色，按「管理员」级看待，
 * 也就是只有超级管理员与 007 能禁用或改它；内置角色照 ADMIN_ROLE_RANK。
 */
export function adminTargetRank(role: string): number {
  const rank = adminRoleRank(role);
  return rank > 0 ? rank : ADMIN_ROLE_RANK.admin;
}

/** 全量角色：007 与超级管理员不受板块 scopes 限制。 */
export function isGlobalAdminRole(role: string): boolean {
  return adminRoleRank(role) >= ADMIN_ROLE_RANK.super_admin;
}

/** 只能看自己商户数据的角色：门禁会强制按 admin_users.merchant_id 过滤。 */
export const MERCHANT_SCOPED_ROLES: readonly AdminRole[] = ["merchant"];

const MODEL = `
[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = r.sub == p.sub && (p.obj == "*" || keyMatch2(r.obj, p.obj)) && (p.act == "*" || r.act == p.act)
`;

const POLICIES: Array<[AdminRole, string, string]> = [
  // 007：全局唯一，站得比超级管理员还高；策略上就是全量，护栏在 admin-roles.ts。
  ["system_007", "*", "*"],
  ["super_admin", "*", "*"],
  // 管理员：除了管理员账号本身，其它都管（含订阅、云桌面）。
  ["admin", "orders", "*"],
  ["admin", "users", "*"],
  ["admin", "market", "*"],
  ["admin", "promptmall", "*"],
  ["admin", "subscriptions", "*"],
  ["admin", "desktops", "*"],
  // 官网：线索与联系信息是客服的日常，管理员全开。
  ["admin", "leads", "*"],
  ["admin", "site", "*"],
  ["admin", "tokens", "*"],
  // 广告位分三处（商城 / 开箱商城 / 官网）：运营能改，客服只读，不占 settings 那格。
  ["admin", "ads", "*"],
  ["admin", "analytics", "read"],
  ["admin", "audit", "read"],
  ["admin", "settings", "read"],
  // 运营：订阅的日常维护（续费/赠期/改档）与云桌面运维
  ["ops", "subscriptions", "*"],
  ["ops", "desktops", "*"],
  // 商户：只能维护自己商户的订阅，具体范围由 merchant_id 二次限制。
  ["merchant", "subscriptions", "*"],
  // 客服：订阅只读
  ["support", "subscriptions", "read"],
  // 客服跟进官网线索（改状态、写备注），官网联系信息只读
  ["support", "leads", "*"],
  ["support", "site", "read"],
  ["ops", "leads", "read"],
  ["ops", "site", "read"],
  // Operations: the market shelves and the integration tokens; no users, no money, no server settings.
  ["ops", "market", "*"],
  // 开箱商城：运营可审核/上下架，客服只读（按板块分权时再叠加每个管理员的 scopes）
  ["ops", "promptmall", "*"],
  ["ops", "ads", "*"],
  ["support", "promptmall", "read"],
  ["support", "ads", "read"],
  ["ops", "analytics", "read"],
  ["ops", "tokens", "*"],
  ["ops", "orders", "read"],
  ["ops", "users", "read"],
  ["ops", "audit", "read"],
  // Support: account lookup and disable/revoke, order lookup, audit; no refunds, prices, settings or market edits.
  ["support", "users", "*"],
  ["support", "orders", "read"],
  ["support", "audit", "read"],
  ["support", "market", "read"],
];

let enforcerPromise: Promise<Enforcer> | null = null;

export function permissionEnforcer(): Promise<Enforcer> {
  if (!enforcerPromise) {
    enforcerPromise = (async () => {
      const enforcer = await newEnforcer(newModelFromString(MODEL));
      for (const [role, resource, action] of POLICIES) await enforcer.addPolicy(role, resource, action);
      return enforcer;
    })();
  }
  return enforcerPromise;
}

export async function adminAllows(role: string, resource: string, action: string): Promise<boolean> {
  if (!(ADMIN_ROLES as string[]).includes(role)) return false;
  return (await permissionEnforcer()).enforce(role, resource, action);
}

export const ADMIN_RESOURCES = ["orders", "users", "market", "promptmall", "subscriptions", "desktops", "leads", "site", "ads", "settings", "tokens", "audit", "admins", "analytics"] as const;

/** 板块的中文名：勾选界面、403 提示、审计日志共用一份，避免三处各写一遍。 */
export const ADMIN_RESOURCE_LABELS: Record<string, string> = {
  orders: "订单",
  users: "账号",
  market: "市场",
  promptmall: "开箱商城",
  subscriptions: "订阅与商户",
  desktops: "云桌面",
  leads: "官网线索",
  site: "官网设置",
  ads: "广告配置",
  settings: "支付与通知",
  tokens: "API 令牌",
  audit: "审计日志",
  admins: "管理员",
  analytics: "行为分析",
};

/**
 * 板块分权判定：super_admin 始终全量；未配置 scopes 的账号回落到角色策略；
 * 配了 scopes 的账号只能进列出的板块。
 */
export function scopeAllows(role: string, scopes: readonly string[] | null | undefined, resource: string): boolean {
  if (isGlobalAdminRole(role)) return true;
  if (!scopes || !scopes.length) return true;
  return scopes.includes(resource);
}

/** 只保留合法板块名，去重；用于写入 admin_users.scopes。 */
export function normalizeScopes(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null;
  const picked = [...new Set(input.map((value) => String(value).trim()).filter((value) => (ADMIN_RESOURCES as readonly string[]).includes(value)))];
  return picked.length ? picked : null;
}

/** What the console should show for one signed-in role, so the UI never hard-codes a second permission table. */
export async function rolePermissions(role: string): Promise<Record<string, { read: boolean; write: boolean }>> {
  const out: Record<string, { read: boolean; write: boolean }> = {};
  for (const resource of ADMIN_RESOURCES) {
    out[resource] = {
      read: await adminAllows(role, resource, "read"),
      write: await adminAllows(role, resource, "write"),
    };
  }
  return out;
}

/** The raw policy matrix for the super-admin role overview. */
export async function policyMatrix(): Promise<Array<{ role: string; resource: string; action: string }>> {
  const policies = await (await permissionEnforcer()).getPolicy();
  return policies.map(([role, resource, action]) => ({ role, resource, action }));
}

export interface AdminPermission {
  resource: string;
  action: "read" | "write";
}

/** One mapping for every console route: unknown admin routes fall back to super-admin-only settings. */
export function adminPermissionFor(method: string, pathname: string): AdminPermission {
  const read = method.toUpperCase() === "GET";
  const action: "read" | "write" = read ? "read" : "write";
  if (pathname.startsWith("/api/admin/leads")) return { resource: "leads", action };
  if (pathname.startsWith("/api/admin/site")) return { resource: "site", action };
  if (pathname.startsWith("/api/admin/promptmall")) return { resource: "promptmall", action };
  if (pathname.startsWith("/api/admin/ads")) return { resource: "ads", action };
  // 云桌面是独立板块：它带着租户的邮箱、订单与连接地址，不能和「订阅」共用一个资源位，
  // 否则商户/客服角色会顺着 subscriptions 的授权看到全平台的桌面（见 permissions.test.ts）。
  if (pathname.startsWith("/api/admin/cloud-desktops")) return { resource: "desktops", action };
  if (pathname.startsWith("/api/admin/subscriptions")) return { resource: "subscriptions", action };
  if (pathname.startsWith("/api/admin/admins") || pathname.startsWith("/api/admin/role-templates")) return { resource: "admins", action };
  if (pathname.startsWith("/api/admin/merchants") || pathname.startsWith("/api/admin/merchant-members")) return { resource: "admins", action };
  if (pathname.startsWith("/api/admin/users")) return { resource: "users", action };
  if (pathname === "/api/admin/confirm" || pathname === "/api/admin/refund") return { resource: "orders", action: "write" };
  if (pathname.startsWith("/api/admin/orders") || pathname === "/api/admin/stats") return { resource: "orders", action };
  if (pathname.startsWith("/api/admin/audit")) return { resource: "audit", action: "read" };
  if (pathname.startsWith("/api/admin/analytics")) return { resource: "analytics", action: "read" };
  if (pathname.startsWith("/api/admin/api-tokens") || pathname.startsWith("/api/admin/api-logs")) return { resource: "tokens", action };
  if (
    pathname.startsWith("/api/admin/market") ||
    pathname.startsWith("/api/admin/resource") ||
    pathname.startsWith("/api/admin/releases") ||
    pathname === "/api/admin/rebuild"
  ) return { resource: "market", action };
  if (
    pathname.startsWith("/api/admin/settings") ||
    pathname.startsWith("/api/admin/test-notify") ||
    pathname.startsWith("/api/admin/qr") ||
    pathname.startsWith("/api/admin/reveal") ||
    pathname === "/api/admin/clear-test"
  ) return { resource: "settings", action };
  return { resource: "settings", action: "write" };
}
