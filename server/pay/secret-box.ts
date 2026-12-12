// 敏感配置的加解密：OIDC 客户端 secret 与 webhook secret 共用一套。
// AES-256-GCM，密钥由 env 提供（OIDC_CLIENT_SECRET_KEY，缺省回落 OIDC_ADMIN_SECRET）。
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function deriveKey(masterKey: string): Buffer {
  return createHash("sha256").update(masterKey).digest();
}

/** 输出 iv.tag.cipher，全部 base64url。 */
export function sealSecret(masterKey: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(masterKey), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function openSecret(masterKey: string, payload: string): string {
  const [iv, tag, body] = payload.split(".");
  if (!iv || !tag || !body) throw new Error("malformed sealed secret");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(masterKey), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

export function randomSecret(prefix: string): string {
  return prefix + randomBytes(30).toString("base64url");
}
