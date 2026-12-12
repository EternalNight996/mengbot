// Shared contracts for every MengBot layer: unlock SKUs, prices, order shapes.
// Keep this package dependency-free so it can be imported by the desktop app, the
// service, the admin BFF and the cloud runtime without pulling a framework in.

export const UNLOCK_SKUS = {
  "extend-v1": { label: "扩展解锁", priceFen: 900, bots: 10, apps: 5, tasks: 20, devices: 1 },
  "plus-lifetime": { label: "进阶永久", priceFen: 9900, bots: 30, apps: 20, tasks: null, devices: 3 },
  "supreme-lifetime": { label: "至尊永久", priceFen: 29900, bots: null, apps: null, tasks: null, devices: null },
} as const;

export type UnlockSku = keyof typeof UNLOCK_SKUS;

export interface UnlockGrant {
  sku: UnlockSku;
  codeId: string;
  activatedAt: string;
}

export interface UnlockCaps {
  bots: number | null;
  apps: number | null;
  tasks: number | null;
  devices: number | null;
}

export interface UnlockStatus {
  unlocked: boolean;
  grants: UnlockGrant[];
  caps: UnlockCaps;
}

export const NO_UNLOCK_CAPS: UnlockCaps = { bots: null, apps: null, tasks: null, devices: null };

export function capsForGrants(grants: readonly UnlockGrant[]): UnlockCaps {
  const keys = ["bots", "apps", "tasks", "devices"] as const;
  const unlimited = { bots: false, apps: false, tasks: false, devices: false };
  const numbers = { bots: null as number | null, apps: null as number | null, tasks: null as number | null, devices: null as number | null };
  for (const grant of grants) {
    const sku = UNLOCK_SKUS[grant.sku];
    if (!sku) continue;
    for (const key of keys) {
      const value = sku[key];
      if (value === null) unlimited[key] = true;
      else numbers[key] = Math.max(numbers[key] ?? 0, value);
    }
  }
  const caps: UnlockCaps = { ...NO_UNLOCK_CAPS };
  for (const key of keys) caps[key] = unlimited[key] ? null : (numbers[key] ?? null);
  return caps;
}

export function isUnlockSku(value: string): value is UnlockSku {
  return Object.prototype.hasOwnProperty.call(UNLOCK_SKUS, value);
}

export interface RedeemPayload {
  sku: UnlockSku;
  id: string;
}

/** One-time unlock prices in fen, derived from the SKU table. */
export const SKU_PRICES_FEN: Record<UnlockSku, number> = {
  "extend-v1": UNLOCK_SKUS["extend-v1"].priceFen,
  "plus-lifetime": UNLOCK_SKUS["plus-lifetime"].priceFen,
  "supreme-lifetime": UNLOCK_SKUS["supreme-lifetime"].priceFen,
};

export type PayKind = "unlock" | "subscription" | "addon" | "seat" | "credit";

export type PayOrderStatus = "new" | "review" | "paid" | "expired" | "refunded";

export interface SubscriptionPlan {
  id: string;
  name: string;
  priceFen: number;
  /** How long one payment keeps the plan. */
  days: number;
  bots: number | null;
  apps: number | null;
  /** 记忆服务的显式配额（下发给第三方，避免对方自行换算）。null = 不限。 */
  cards: number | null;
  rpm: number | null;
  vaults: number | null;
  /** 自动云备份保留天数；0 表示不提供，null 表示不限（同档位共用一份容灾副本）。 */
  backupDays: number | null;
  /** 异地容灾：命中的档位可以在主集群故障时从异地副本恢复。 */
  dr: boolean;
  /** 桌面端的套餐档位。和 sku 写在同一条契约里：新增套餐只改这一处，不再另外维护映射表。 */
  tier: SubscriptionTier;
}

/** 桌面客户端的档位名（entitlement.tier 的取值域）。 */
export type SubscriptionTier = "personal" | "pro" | "max" | "merchant" | "merchant_pro" | "memory_basic" | "memory_pro";

export const SUBSCRIPTION_PLANS: Record<string, SubscriptionPlan> = {
  // 半年 / 年付：半年按月价 ×5.5，年付按月价 ×10（相当送两个月）。
  "sub-personal-half": { id: "sub-personal-half", name: "MengBot 个人版（半年）", priceFen: 9900, days: 182, bots: 10, apps: 3, cards: 2000, rpm: 150, vaults: 1, tier: "personal", backupDays: 7, dr: false },
  "sub-personal-year": { id: "sub-personal-year", name: "MengBot 个人版（年付）", priceFen: 18000, days: 365, bots: 10, apps: 3, cards: 2000, rpm: 150, vaults: 1, tier: "personal", backupDays: 7, dr: false },
  "sub-pro-half": { id: "sub-pro-half", name: "MengBot 团队版（半年）", priceFen: 64900, days: 182, bots: 10, apps: 5, cards: 10000, rpm: 300, vaults: 1, tier: "pro", backupDays: 14, dr: false },
  "sub-pro-year": { id: "sub-pro-year", name: "MengBot 团队版（年付）", priceFen: 118000, days: 365, bots: 10, apps: 5, cards: 10000, rpm: 300, vaults: 1, tier: "pro", backupDays: 14, dr: false },
  "sub-max-half": { id: "sub-max-half", name: "MengBot 旗舰版（半年）", priceFen: 219400, days: 182, bots: null, apps: null, cards: 100000, rpm: 1000, vaults: 5, tier: "max", backupDays: 30, dr: true },
  "sub-max-year": { id: "sub-max-year", name: "MengBot 旗舰版（年付）", priceFen: 399000, days: 365, bots: null, apps: null, cards: 100000, rpm: 1000, vaults: 5, tier: "max", backupDays: 30, dr: true },
  "sub-merchant-half": { id: "sub-merchant-half", name: "MengBot 商户托管（半年）", priceFen: 109500, days: 182, bots: null, apps: null, cards: 50000, rpm: 600, vaults: 10, tier: "merchant", backupDays: 30, dr: true },
  "sub-merchant-year": { id: "sub-merchant-year", name: "MengBot 商户托管（年付）", priceFen: 199000, days: 365, bots: null, apps: null, cards: 50000, rpm: 600, vaults: 10, tier: "merchant", backupDays: 30, dr: true },
  "sub-merchant-pro-half": { id: "sub-merchant-pro-half", name: "MengBot 商户托管 Pro（半年）", priceFen: 549500, days: 182, bots: null, apps: null, cards: 500000, rpm: 2000, vaults: 50, tier: "merchant_pro", backupDays: 90, dr: true },
  "sub-merchant-pro-year": { id: "sub-merchant-pro-year", name: "MengBot 商户托管 Pro（年付）", priceFen: 999000, days: 365, bots: null, apps: null, cards: 500000, rpm: 2000, vaults: 50, tier: "merchant_pro", backupDays: 90, dr: true },
  "sub-memory-basic-half": { id: "sub-memory-basic-half", name: "记忆云端 · 基础（半年）", priceFen: 10500, days: 182, bots: null, apps: null, cards: 5000, rpm: 120, vaults: 3, tier: "memory_basic", backupDays: 7, dr: false },
  "sub-memory-basic-year": { id: "sub-memory-basic-year", name: "记忆云端 · 基础（年付）", priceFen: 19000, days: 365, bots: null, apps: null, cards: 5000, rpm: 120, vaults: 3, tier: "memory_basic", backupDays: 7, dr: false },
  "sub-memory-pro-half": { id: "sub-memory-pro-half", name: "记忆云端 · 专业（半年）", priceFen: 27000, days: 182, bots: null, apps: null, cards: 30000, rpm: 600, vaults: 10, tier: "memory_pro", backupDays: 30, dr: true },
  "sub-memory-pro-year": { id: "sub-memory-pro-year", name: "记忆云端 · 专业（年付）", priceFen: 49000, days: 365, bots: null, apps: null, cards: 30000, rpm: 600, vaults: 10, tier: "memory_pro", backupDays: 30, dr: true },
  // memory-eternal 的记忆服务会员：终端用户订阅记忆云端用，跟 MengBot 的机器人托管无关。
  "sub-memory-basic": { id: "sub-memory-basic", name: "记忆云端 · 基础", priceFen: 1900, days: 30, bots: null, apps: null, cards: 5000, rpm: 120, vaults: 3, tier: "memory_basic", backupDays: 7, dr: false },
  "sub-memory-pro": { id: "sub-memory-pro", name: "记忆云端 · 专业", priceFen: 4900, days: 30, bots: null, apps: null, cards: 30000, rpm: 600, vaults: 10, tier: "memory_pro", backupDays: 30, dr: true },
  // 商户托管套餐：买的是「一个商户实例的托管权」，配额按商户整体算（不是按人头重复计费）。
  "sub-merchant": { id: "sub-merchant", name: "MengBot 商户托管（月付）", priceFen: 19900, days: 30, bots: null, apps: null, cards: 50000, rpm: 600, vaults: 10, tier: "merchant", backupDays: 30, dr: true },
  "sub-merchant-pro": { id: "sub-merchant-pro", name: "MengBot 商户托管 Pro（月付）", priceFen: 99900, days: 30, bots: null, apps: null, cards: 500000, rpm: 2000, vaults: 50, tier: "merchant_pro", backupDays: 90, dr: true },
  "sub-personal": { id: "sub-personal", name: "MengBot 个人版（月付）", priceFen: 1800, days: 30, bots: 10, apps: 3, cards: 2000, rpm: 150, vaults: 1, tier: "personal", backupDays: 7, dr: false },
  "sub-pro": { id: "sub-pro", name: "MengBot 团队版（月付）", priceFen: 11800, days: 30, bots: 10, apps: 5, cards: 10000, rpm: 300, vaults: 1, tier: "pro", backupDays: 14, dr: false },
  "sub-max": { id: "sub-max", name: "MengBot 旗舰版（月付）", priceFen: 39900, days: 30, bots: null, apps: null, cards: 100000, rpm: 1000, vaults: 5, tier: "max", backupDays: 30, dr: true },
};

export interface OrderSummary {
  id: string;
  sku: string;
  kind: PayKind;
  priceFen: number;
  status: PayOrderStatus;
  phone?: string;
  code?: string;
  createdAt: string;
}

/** 云电脑加购：一次性买一段时长（天），不走订阅席位数。 */
export interface CloudAddonSku {
  id: string;
  label: string;
  priceFen: number;
  days: number;
  /** 0 = 7×24 常驻；>0 = 每月可用小时数 */
  hoursPerMonth: number;
  cpu: string;
  memoryGb: number;
}

export const CLOUD_ADDON_SKUS: Record<string, CloudAddonSku> = {
  "cloud-40h": { id: "cloud-40h", label: "云电脑 · 弹性 40 小时/月", priceFen: 4900, days: 30, hoursPerMonth: 40, cpu: "4C", memoryGb: 8 },
  "cloud-160h": { id: "cloud-160h", label: "云电脑 · 弹性 160 小时/月", priceFen: 16900, days: 30, hoursPerMonth: 160, cpu: "4C", memoryGb: 8 },
  "cloud-7x24-4c8g": { id: "cloud-7x24-4c8g", label: "云电脑 · 7×24 常驻（4C8G）", priceFen: 22900, days: 30, hoursPerMonth: 0, cpu: "4C", memoryGb: 8 },
  "cloud-7x24-8c16g": { id: "cloud-7x24-8c16g", label: "云电脑 · 7×24 常驻（8C16G）", priceFen: 34900, days: 30, hoursPerMonth: 0, cpu: "8C", memoryGb: 16 },
};

/** 团队席位：按月/按年卖的「人」，一台共享云可坐 12 人。价格是每席。 */
export interface TeamSeatSku {
  id: string;
  label: string;
  perSeatFen: number;
  days: number;
  period: "month" | "year";
  kind: "shared" | "dedicated";
  minSeats: number;
}

export const TEAM_SEAT_SKUS: Record<string, TeamSeatSku> = {
  "seat-team-shared": { id: "seat-team-shared", label: "团队席位 · 共享云（月付）", perSeatFen: 19900, days: 30, period: "month", kind: "shared", minSeats: 10 },
  "seat-team-shared-year": { id: "seat-team-shared-year", label: "团队席位 · 共享云（年付）", perSeatFen: 199000, days: 365, period: "year", kind: "shared", minSeats: 10 },
  "seat-team-dedicated": { id: "seat-team-dedicated", label: "团队席位 · 独享云（月付）", perSeatFen: 29900, days: 30, period: "month", kind: "dedicated", minSeats: 5 },
  "seat-team-dedicated-year": { id: "seat-team-dedicated-year", label: "团队席位 · 独享云（年付）", perSeatFen: 299000, days: 365, period: "year", kind: "dedicated", minSeats: 5 },
};

/** 点数加量包：一次性买、永不过期（订阅每月送的点数才随订阅失效）。 */
export interface CreditPack {
  id: string;
  label: string;
  priceFen: number;
  points: number;
}

export const CREDIT_PACKS: Record<string, CreditPack> = {
  "credit-2k": { id: "credit-2k", label: "点数包 · 1,200 点", priceFen: 3000, points: 1200 },
  "credit-7k": { id: "credit-7k", label: "点数包 · 4,000 点", priceFen: 10000, points: 4000 },
  "credit-22k": { id: "credit-22k", label: "点数包 · 12,000 点", priceFen: 30000, points: 12000 },
};
