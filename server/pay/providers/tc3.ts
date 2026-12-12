// 腾讯云 TC3-HMAC-SHA256 签名（零依赖）。文档：cloud.tencent.com/document/api/…/请求结构。
import { createHash, createHmac } from "node:crypto";

export interface Tc3Input {
  secretId: string;
  secretKey: string;
  service: string;
  host: string;
  action: string;
  version: string;
  region?: string;
  payload: string;
  timestamp?: number;
}

export interface Tc3Result {
  headers: Record<string, string>;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
}

const sha256hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const hmac = (key: Buffer | string, text: string): Buffer => createHmac("sha256", key).update(text, "utf8").digest();

export function signTc3(input: Tc3Input): Tc3Result {
  const now = input.timestamp ?? Math.floor(Date.now() / 1000);
  const date = new Date(now * 1000).toISOString().slice(0, 10);
  const contentType = "application/json; charset=utf-8";

  const canonicalHeaders = [
    "content-type:" + contentType,
    "host:" + input.host,
    "x-tc-action:" + input.action.toLowerCase(),
  ].join("\n") + "\n";
  const signedHeaders = "content-type;host;x-tc-action";

  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders, sha256hex(input.payload)].join("\n");

  const scope = date + "/" + input.service + "/tc3_request";
  const stringToSign = ["TC3-HMAC-SHA256", String(now), scope, sha256hex(canonicalRequest)].join("\n");

  const secretDate = hmac("TC3" + input.secretKey, date);
  const secretService = hmac(secretDate, input.service);
  const secretSigning = hmac(secretService, "tc3_request");
  const signature = createHmac("sha256", secretSigning).update(stringToSign, "utf8").digest("hex");

  const headers: Record<string, string> = {
    Authorization: "TC3-HMAC-SHA256 Credential=" + input.secretId + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature,
    "Content-Type": contentType,
    Host: input.host,
    "X-TC-Action": input.action,
    "X-TC-Timestamp": String(now),
    "X-TC-Version": input.version,
  };
  if (input.region) headers["X-TC-Region"] = input.region;

  return { headers, canonicalRequest, stringToSign, signature };
}
