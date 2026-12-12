// 账号页的角色护栏：谁能对谁做什么，只看等级，不看页面按钮。
// 纯逻辑、无 IO —— 读库、鉴权、HTTP 都在 server.ts，这样越级规则可以单独单测。
// 等级表的唯一实现在 ./permissions.ts（ADMIN_ROLE_RANK），这里只做判定，不复制一份等级。
import { ADMIN_ROLE_LABELS, ADMIN_ROLE_RANK, adminRoleRank, adminTargetRank, type AdminRole } from "./permissions.ts";

/** 007：全局唯一的最高角色，等级 100，只允许存在一个，且只能由启动引导创建。 */
export const SYSTEM_007_ROLE = "system_007";

/** 角色等级的同名入口：实现仍在 permissions.ts，避免第二套等级表。 */
export const adminRank = adminRoleRank;

/** 敏感动作：禁用（含启用走同一条）、改角色、删除。 */
export type AdminAction = "disable" | "role" | "delete";

/** 判定需要的账号最小信息，admin_users 的一行或一个会话都能直接传。 */
export interface AdminSubject {
  id?: string | null;
  email?: string | null;
  role: string;
}

/** 判定结果码：403 响应体里的 code 直接用这个，前端按码决定提示。 */
export type AdminGuardCode =
  | "ok"
  | "unknown_actor"
  | "unknown_target"
  | "self"
  | "same_level"
  | "higher_level"
  | "role_not_grantable"
  | "system_007_exists";

export interface AdminGuardDecision {
  allowed: boolean;
  code: AdminGuardCode;
  /** 给用户看的中文原因；allowed 时为空串。 */
  error: string;
}

/** 判定用的是哪个动作，拼中文提示时用。 */
const ACTION_LABELS: Record<AdminAction, string> = {
  disable: "禁用",
  role: "改角色",
  delete: "删除",
};

function allow(): AdminGuardDecision {
  return { allowed: true, code: "ok", error: "" };
}

function deny(code: AdminGuardCode, error: string): AdminGuardDecision {
  return { allowed: false, code, error };
}

function roleLabel(role: string): string {
  return ADMIN_ROLE_LABELS[role as AdminRole] ?? role;
}

/** 同一个账号：有 id 比 id，没有 id（只认签名的应急会话）比邮箱。 */
function isSameSubject(actor: AdminSubject, target: AdminSubject): boolean {
  if (actor.id && target.id) return actor.id === target.id;
  const a = String(actor.email ?? "").trim().toLowerCase();
  const b = String(target.email ?? "").trim().toLowerCase();
  return Boolean(a) && a === b;
}

/**
 * 谁能对谁做什么：规则只有三条 —— 不能动自己、不能动同级、不能动上级。
 * 等级低的账号完全看不到按钮，但真正的拒绝发生在这里，前端只是提示。
 */
export function canActOn(actor: AdminSubject, target: AdminSubject, action: AdminAction): AdminGuardDecision {
  const label = ACTION_LABELS[action];
  const actorRank = adminRank(actor?.role ?? "");
  if (actorRank <= 0) return deny("unknown_actor", "当前账号没有可用的管理等级，不能" + label + "别人");
  if (!target || !target.role) return deny("unknown_target", "目标账号不存在");
  if (isSameSubject(actor, target)) return deny("self", "不能" + label + "自己");
  const targetRank = adminTargetRank(target.role);
  if (targetRank > actorRank) return deny("higher_level", "不能" + label + "等级更高的账号（" + roleLabel(target.role) + "）");
  if (targetRank === actorRank) return deny("same_level", "不能" + label + "同级账号（" + roleLabel(target.role) + "）");
  return allow();
}

/** 授予角色时要看的现场：已存在的管理员角色，用来判 007 唯一。 */
export interface RoleGrantContext {
  /** 库里全部管理员现状的 role 列表（至少包含目标这一行）。 */
  takenRoles?: readonly string[];
}

/** 现在有几个 007：正常只能是 0 或 1。 */
export function countSystem007(roles: readonly string[]): number {
  return roles.filter((role) => role === SYSTEM_007_ROLE).length;
}

/** 全局是否恰好只有一个 007（落地后的稳态）。 */
export function isSole007(roles: readonly string[]): boolean {
  return countSystem007(roles) === 1;
}

/**
 * 当前账号能授予哪些角色：只能是等级严格低于自己的内置角色。
 * 007 永远不出现在选项里（唯一账号由初始化脚本创建），所以超管也授不出第二个超管。
 */
export function roleOptions(actor: AdminSubject): AdminRole[] {
  const actorRank = adminRank(actor?.role ?? "");
  if (actorRank <= 0) return [];
  return (Object.keys(ADMIN_ROLE_RANK) as AdminRole[]).filter(
    (role) => role !== SYSTEM_007_ROLE && adminRank(role) < actorRank,
  );
}

/**
 * 能不能把某个账号改成 role：
 * 1) 不能越级授予（只能授等级更低的角色）；
 * 2) 007 唯一 —— 已有 007 时返回 system_007_exists，没有时也不允许后台授予（只能初始化脚本创建）。
 */
export function canAssignRole(actor: AdminSubject, role: string, context: RoleGrantContext = {}): AdminGuardDecision {
  if (adminRank(actor?.role ?? "") <= 0) return deny("unknown_actor", "当前账号没有可用的管理等级，不能改角色");
  if (!Object.hasOwn(ADMIN_ROLE_RANK, role)) return deny("role_not_grantable", "没有这个角色");
  if (role === SYSTEM_007_ROLE) {
    return countSystem007(context.takenRoles ?? []) > 0
      ? deny("system_007_exists", "007 只能有一个，已经存在了")
      : deny("role_not_grantable", "007 只能由启动脚本创建，不能在后台授予");
  }
  if (!roleOptions(actor).includes(role as AdminRole)) {
    return deny("role_not_grantable", "不能把账号改成不低于自己的角色（" + roleLabel(role) + "）");
  }
  return allow();
}

/** PUT /api/admin/admins 只允许动的敏感字段。 */
export interface AdminSensitivePatch {
  role?: string;
  disabled?: boolean;
}

/**
 * 一次 PUT 的总判定：禁用与改角色各判一次，角色还要过授予规则。
 * 字段没变（role 与现状相同）不算敏感操作，避免前端原样回传就被拒。
 */
export function guardAdminPatch(
  actor: AdminSubject,
  target: AdminSubject,
  patch: AdminSensitivePatch,
  context: RoleGrantContext = {},
): AdminGuardDecision {
  if (typeof patch.disabled === "boolean") {
    const decision = canActOn(actor, target, "disable");
    if (!decision.allowed) return decision;
  }
  if (patch.role !== undefined && patch.role !== target.role) {
    const decision = canActOn(actor, target, "role");
    if (!decision.allowed) return decision;
    const granted = canAssignRole(actor, patch.role, context);
    if (!granted.allowed) return granted;
  }
  return allow();
}

/** 首次登录强制改密：库里 must_change_password 为 true 时才算数，默认不拦。 */
export function needsPasswordChange(flag: unknown): boolean {
  return flag === true;
}

/** 强制改密期间仍可用的控制台路由：只能改密，或退出重新登录。 */
export const PASSWORD_CHANGE_ALLOWED: readonly string[] = ["/api/admin/password", "/api/admin/logout"];

/** 账号被 must_change_password 标记时，除改密/退出外的每个控制台请求都应被拒绝。 */
export function passwordChangeRequired(actor: { mustChangePassword?: boolean } | null | undefined, pathname: string): boolean {
  if (!actor?.mustChangePassword) return false;
  return !PASSWORD_CHANGE_ALLOWED.includes(pathname.split("?")[0] ?? pathname);
}
