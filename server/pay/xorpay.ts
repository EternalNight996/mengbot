// XorPay (xorpay.com) over plain HTTPS: create a native WeChat order, ask its state, and check
// the callback signature. No SDK: the whole protocol is four fields and one MD5.
import { createHash } from "node:crypto";

export function md5Lower(text: string): string {
  return createHash("md5").update(text, "utf8").digest("hex").toLowerCase();
}

export interface XorPayConfig {
  aid: string;
  secret: string;
  notifyUrl: string;
  baseUrl?: string;
}

export function createSign(input: { name: string; payType: string; price: string; orderId: string; notifyUrl: string; secret: string }): string {
  return md5Lower(input.name + input.payType + input.price + input.orderId + input.notifyUrl + input.secret);
}

export function notifySign(input: { aoid: string; orderId: string; payPrice: string; payTime: string; secret: string }): string {
  return md5Lower(input.aoid + input.orderId + input.payPrice + input.payTime + input.secret);
}

/** True when the callback carries a signature made with our app secret. */
export function verifyNotify(fields: Record<string, string>, secret: string): boolean {
  const sign = fields.sign ?? "";
  // An unconfigured secret used to make the expected signature a known md5 over the other fields. No secret,
  // no callback: the route is also gated by the channel, but this function must never say "valid" for "".
  if (!sign || !secret) return false;
  const expected = notifySign({
    aoid: fields.aoid ?? "",
    orderId: fields.order_id ?? "",
    payPrice: fields.pay_price ?? "",
    payTime: fields.pay_time ?? "",
    secret,
  });
  return sign.toLowerCase() === expected;
}

/** The callback's price is yuan as a string ("9.00"); the order stores fen. */
export function notifyAmountMatches(payPrice: string, expectedFen: number): boolean {
  const fen = Math.round(Number(payPrice) * 100);
  return Number.isFinite(fen) && fen === expectedFen;
}

export type PayChannel = "native" | "alipay";

export interface XorPayOrder {
  aoid: string;
  qr: string;
  expiresIn: number;
}

/** The status codes the docs list, in words a person can act on. */
export function xorpayErrorText(status: string): string {
  const known: Record<string, string> = {
    missing_argument: "缺少必填参数，请检查商品名、金额和订单号。",
    pay_type_error: "支付类型错误：只支持微信扫码（native）或支付宝当面付（alipay）。",
    app_off: "XorPay 账号被冻结，请联系客服。",
    aid_not_exist: "XorPay 的 appid 不存在，请核对后台。",
    sign_error: "签名错误：检查拼接顺序、app_secret 是否有空格、金额是否为「9.00」这种字符串。",
    order_payed: "这个订单已经支付过了。",
    order_expire: "订单已过期，请重新下单。",
    order_exist: "订单号重复且参数不同，请换一个订单号。",
    wechat_api_error: "微信侧可能触发风控，请联系客服核实。",
    invalid_openid: "OpenID 无效，请用 XorPay 的 openid 接口。",
    fee_error: "XorPay 平台余额不足（平台手续费从余额扣），请先到后台充值。",
    alipay_api_error: "支付宝侧报错：可能未签约或授权过期，请到 XorPay 后台重新扫码授权。",
  };
  return known[status] ?? "XorPay 返回错误：" + status;
}

/** POST /api/pay/<aid>: the response is either an error status or {status:"ok", aoid, info:{qr}}. */
export async function createNativeOrder(cfg: XorPayConfig, input: { name: string; price: string; orderId: string; payType?: PayChannel; more?: string }): Promise<XorPayOrder> {
  const payType: PayChannel = input.payType ?? "native";
  const body = new URLSearchParams({
    name: input.name,
    pay_type: payType,
    price: input.price,
    order_id: input.orderId,
    notify_url: cfg.notifyUrl,
    ...(input.more ? { more: input.more } : {}),
    sign: createSign({ name: input.name, payType, price: input.price, orderId: input.orderId, notifyUrl: cfg.notifyUrl, secret: cfg.secret }),
  });
  const response = await fetch((cfg.baseUrl ?? "https://xorpay.com") + "/api/pay/" + encodeURIComponent(cfg.aid), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const answer = await response.json().catch(() => ({})) as { status?: string; aoid?: string; info?: { qr?: string }; expires_in?: number };
  if (answer.status !== "ok" || !answer.aoid || !answer.info?.qr) {
    throw new Error(xorpayErrorText(String(answer.status ?? "http_" + response.status)));
  }
  return { aoid: answer.aoid, qr: answer.info.qr, expiresIn: answer.expires_in ?? 7200 };
}

export type XorPayState = "new" | "payed" | "success" | "expire" | "not_exist" | "fee_error";

/** GET /api/query2/<aid>?order_id=..&sign=md5(order_id+secret). */
export async function queryOrder(cfg: XorPayConfig, orderId: string): Promise<XorPayState> {
  const sign = md5Lower(orderId + cfg.secret);
  const url = (cfg.baseUrl ?? "https://xorpay.com") + "/api/query2/" + encodeURIComponent(cfg.aid) + "?order_id=" + encodeURIComponent(orderId) + "&sign=" + sign;
  const response = await fetch(url);
  const answer = await response.json().catch(() => ({})) as { status?: XorPayState };
  return answer.status ?? "not_exist";
}
/** Refund a paid order: POST /api/refund/<aoid> with price + md5(price+secret). Up to 50 partial refunds. */
export async function refundOrder(cfg: XorPayConfig, input: { aoid: string; price: string }): Promise<{ ok: boolean; status: string }> {
  const body = new URLSearchParams({
    price: input.price,
    sign: md5Lower(input.price + cfg.secret),
  });
  const response = await fetch((cfg.baseUrl ?? "https://xorpay.com") + "/api/refund/" + encodeURIComponent(input.aoid), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const answer = await response.json().catch(() => ({})) as { status?: string };
  return { ok: answer.status === "ok", status: answer.status ?? "http_" + response.status };
}
