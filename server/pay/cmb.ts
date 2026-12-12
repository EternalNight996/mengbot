// 招商银行聚合支付（CMB polyPay）接口骨架。
// 备案与商户进件完成后，按银行下发的接口文档补齐字段与请求体；在此之前不会发起真实请求。
import { createSign, createVerify } from "node:crypto";

export interface CmbConfig {
  merchantNo: string;
  appId: string;
  privateKey: string;
  platformPublicKey: string;
  apiBase: string;
}

export interface CmbOrderInput {
  name: string;
  priceFen: number;
  orderId: string;
  notifyUrl: string;
}

/** RSA-SHA256 signature over the bank's canonical string. */
export function cmbSign(content: string, privateKeyPem: string): string {
  return createSign("RSA-SHA256").update(content, "utf8").sign(privateKeyPem, "base64");
}

export function cmbVerify(content: string, signature: string, publicKeyPem: string): boolean {
  try {
    return createVerify("RSA-SHA256").update(content, "utf8").verify(publicKeyPem, signature, "base64");
  } catch {
    return false;
  }
}

/** Placeholder: returns the QR payload once the bank's order API is wired in. */
export async function createCmbOrder(config: CmbConfig, input: CmbOrderInput): Promise<{ qr: string; payUrl?: string; raw: unknown }> {
  void input;
  if (!config.merchantNo || !config.appId || !config.privateKey || !config.apiBase) {
    throw new Error("招行聚合支付未配置完整：需要商户号、AppID、私钥和接口地址。");
  }
  // TODO(备案后): 按招行接口文档组装请求（统一下单 / 聚合收银台），签名用 cmbSign，
  // 返回 code_url 或收银台跳转地址。当前仅保留骨架，避免在文档确认前调用真实接口。
  throw new Error("招行聚合支付接口骨架已就绪，等待银行文档确认下单字段后接入。");
}

export function verifyCmbNotify(config: CmbConfig, rawBody: string, signature: string): boolean {
  if (!config.platformPublicKey) return false;
  return cmbVerify(rawBody, signature, config.platformPublicKey);
}

export async function refundCmbOrder(config: CmbConfig, orderId: string, priceFen: number): Promise<void> {
  void config; void orderId; void priceFen;
  throw new Error("招行聚合支付退款待接入。");
}
