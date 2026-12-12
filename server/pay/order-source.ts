// 订单来源：note 里的 `source:<channel>[.<entry>]`，管理台「来源」列与筛选用它。
//
// channel 是「从哪个产品/入口来的」：
//   client  MengBot 桌面客户端（entry 是客户端里的位置，如 app_card / app_settings）
//   mall    开箱商城（prompt.mengbot.com.cn）
//   market  模板市场（market.mengbot.com.cn）
//   web     网页直购（pay/cloud 上的订阅页、买断页、账户页）
//   api     外部系统用令牌下单
//   memory-eternal 等：白名单里的接入方（ORDER_SOURCE_ALLOWLIST）
//   merchant-<id>：商户托管代付
// entry 是可选的二级信息（unlock / subscribe / account / app_card …）。
//
// 每单都必须有一个来源：没给就按商户、再按购买类型兜底；认不出的字符串记 unverified，
// 既不留空，也不让任意字符串污染来源列。

// credit：信用包/次数包（CREDIT_PACKS）。它的来源口径与买断一致（web.unlock），所以只补类型，不改映射。
export type OrderKind = "unlock" | "subscription" | "addon" | "seat" | "credit";

const allowlist = new Set(
  ["memory-eternal", ...(process.env.ORDER_SOURCE_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)],
);

/** 自家产品的渠道词。unlock / subscribe / account 是历史遗留的「页面」来源，读作 web 下的入口。 */
export const CHANNELS = new Set(["client", "mall", "market", "web", "api", "unlock", "subscribe", "account"]);

/** 历史页面来源 → 现在的 `web.<entry>`。回填与读取都用这套映射，老单子不会变成另一种口径。 */
const LEGACY_ENTRY: Record<string, string> = { unlock: "unlock", subscribe: "subscribe", account: "account" };

export function cleanSourceToken(value: string): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
}

function entryFor(kind: OrderKind): string {
  return kind === "subscription" ? "subscribe" : "unlock";
}

/** 这一单记哪个来源。requested 可以是 `client`、`client.app_card`、`memory-eternal` 这种。 */
export function orderSourceToken(requested: string, kind: OrderKind, merchant = ""): string {
  const raw = cleanSourceToken(requested);
  if (!raw) {
    const shop = cleanSourceToken(merchant);
    if (shop) return "merchant-" + shop;
    return "web." + entryFor(kind);
  }
  const [head, ...rest] = raw.split(".");
  const channel = head ?? "";
  const entry = rest.join(".").slice(0, 24);
  if (LEGACY_ENTRY[channel]) return "web." + LEGACY_ENTRY[channel] + (entry ? "." + entry : "");
  if (channel === "client" || channel === "mall" || channel === "market" || channel === "web" || channel === "api") {
    return entry ? channel + "." + entry : channel + "." + entryFor(kind);
  }
  if (allowlist.has(channel)) return entry ? channel + "." + entry : channel;
  if (channel.startsWith("merchant-")) return channel;
  return "unverified";
}

/** 备注里已有的 source: 片段（接入方自己写的）。 */
export function declaredSource(note: string): string {
  return /(?:^|\s)source:([A-Za-z0-9._-]+)/.exec(String(note ?? ""))?.[1] ?? "";
}

/** 把来源写进 note（先清掉旧的 source: 片段），买家备注保留在后面。 */
export function noteWithSource(note: string, token: string): string {
  const remark = String(note ?? "").replace(/(?:^|\s)source:[A-Za-z0-9._-]+/g, " ").replace(/\s+/g, " ").trim();
  return ("source:" + token + (remark ? " " + remark : "")).slice(0, 120);
}

/** 筛选：`client` 命中 `client` 与 `client.app_card`；`all` / `none` / `other` 由调用方处理。 */
export function sourceMatches(token: string, wanted: string): boolean {
  const value = cleanSourceToken(token);
  const want = cleanSourceToken(wanted);
  if (!want) return true;
  return value === want || value.startsWith(want + ".");
}

/** 渠道词（去掉 entry）。 */
export function sourceChannel(token: string): string {
  return cleanSourceToken(token).split(".")[0] ?? "";
}
