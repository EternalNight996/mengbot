// 聚合账户：订阅与梦币余额。
//
// 钥匙只在服务端（electron/cloud-account.mjs 那套桥已经退役），所以这里不做任何网络请求：服务端用
// `GET /api/aggregate/usage` 代查网关的 /entitlements 与 /balance，只回数量与能力名，不回钥匙。
// 金额一律人民币（网关按人民币返回），这里不做汇率换算。

/** 为什么读不到：每个值界面都有一句话对应。 */
export type AggregateFailure = "not_configured" | "not_our_gateway" | "unreachable" | "unauthorized" | "gateway_error";

export interface AggregatePeriod {
  usedCny: number;
  limitCny: number | null;
  resetAt: string | null;
}

export interface AggregateUsage {
  configured: boolean;
  /** Which credential produced these numbers: the person's MengBot account, or a manually saved gateway key. */
  source?: "account" | "manual" | null;
  /** 网关的主机名，页面显示用；永不包含钥匙或路径。 */
  gateway: string | null;
  model: string | null;
  plan: string | null;
  activeUntil: string | null;
  /** 能力 → 这个账户现在能不能用。 */
  caps: Record<string, boolean>;
  /** 网关自己说还没开放的能力。 */
  unavailable: string[];
  dreamcoin: number | null;
  cny: number | null;
  period: AggregatePeriod | null;
  /**
   * 本月的请求数，按能力拆。**没有金额**：网关结算按钥匙汇总，`cost_cny` 恒为 null；
   * 把 null 当 0 显示就是在编数字，所以这一行只报次数。
   */
  usageByCapability?: Array<{ capability: string; requests: number }> | null;
  failure: AggregateFailure | null;
}

const cny = (value: number) => "¥" + (Math.round(value * 100) / 100).toFixed(2);

/** 这个周期还剩多少（不低于 0）；网关没给上限时返回 null，界面显示"不限额"而不是算成 0。 */
export function remainingCny(period: Pick<AggregatePeriod, "usedCny" | "limitCny">): number | null {
  if (period.limitCny === null || period.limitCny === undefined || !Number.isFinite(period.limitCny)) return null;
  const left = period.limitCny - (Number.isFinite(period.usedCny) ? period.usedCny : 0);
  return Math.max(0, Number(left.toFixed(2)));
}

/** 一行用量文案：已用 / 剩余 / 重置日。 */
export function aggregateQuotaLine(usage: AggregateUsage): string {
  const parts: string[] = [];
  if (usage.dreamcoin !== null) parts.push(String(usage.dreamcoin));
  if (usage.period) {
    const left = remainingCny(usage.period);
    parts.push(cny(usage.period.usedCny));
    if (left !== null) parts.push(cny(left));
  }
  return parts.join(" · ");
}

/** 能用的能力，按固定顺序，给"覆盖：对话、图片"那一行用。 */
export const CAPABILITY_ORDER = ["chat", "decision", "image", "video", "tts", "asr", "realtime"] as const;

export function usableCapabilities(usage: AggregateUsage): string[] {
  const caps = usage.caps ?? {};
  return CAPABILITY_ORDER.filter((capability) => caps[capability] === true);
}

/** 能力 → 文案键，与设置页那个"一个厂商一把钥匙"面板共用同一套说法。 */
export const CAPABILITY_LABEL_KEY: Readonly<Record<string, string>> = {
  chat: "settings.vendor.capability.chat",
  decision: "settings.vendor.capability.decision",
  image: "settings.vendor.capability.image",
  video: "settings.vendor.capability.video",
  tts: "settings.vendor.capability.tts",
  asr: "settings.vendor.capability.asr",
  realtime: "settings.vendor.capability.realtime",
};

/** 本月请求数按能力摊开，按固定顺序、只报次数。空数组意味着"这个月还没用过"。 */
export function usageCountLine(usage: AggregateUsage, label: (capability: string) => string): string {
  const rows = usage.usageByCapability ?? [];
  return CAPABILITY_ORDER
    .map((capability) => {
      const row = rows.find((entry) => entry.capability === capability);
      return row && row.requests > 0 ? `${label(capability)} ${row.requests}` : null;
    })
    .filter((line): line is string => Boolean(line))
    .join(" · ");
}
