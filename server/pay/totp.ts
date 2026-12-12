// TOTP（RFC 6238）/ HOTP（RFC 4226），零依赖：base32 + HMAC-SHA1 + 30 秒步长。
// 只用来给管理台做二次验证，不需要兼容非 SHA1 的变体。
import { createHmac, randomBytes } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = String(input ?? "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 20 字节随机密钥的 base32 表示（Google Authenticator 等都能扫）。 */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP：counter 为 8 字节大端整数。 */
export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buffer.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", secret).update(buffer).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const code = ((digest[offset]! & 0x7f) << 24) | (digest[offset + 1]! << 16) | (digest[offset + 2]! << 8) | digest[offset + 3]!;
  return String(code % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secretBase32: string, at: number, stepSeconds = 30, digits = 6): string {
  return hotp(base32Decode(secretBase32), Math.floor(at / 1000 / stepSeconds), digits);
}

/** 校验：允许前后各一个时间窗（时钟漂移 30–60 秒）。 */
export function verifyTotp(secretBase32: string, code: string, options: { at?: number; window?: number; stepSeconds?: number; digits?: number } = {}): boolean {
  const digits = options.digits ?? 6;
  const given = String(code ?? "").replace(/\s/g, "");
  if (!new RegExp("^\\d{" + digits + "}$").test(given)) return false;
  const step = options.stepSeconds ?? 30;
  const at = options.at ?? Date.now();
  const window = options.window ?? 1;
  const counter = Math.floor(at / 1000 / step);
  for (let drift = -window; drift <= window; drift += 1) {
    if (hotp(base32Decode(secretBase32), counter + drift, digits) === given) return true;
  }
  return false;
}

/** 给二维码用的 otpauth 链接。 */
export function otpauthUrl(secretBase32: string, label: string, issuer = "MengBot"): string {
  const text = "otpauth://totp/" + encodeURIComponent(issuer + ":" + label) + "?secret=" + secretBase32 + "&issuer=" + encodeURIComponent(issuer) + "&algorithm=SHA1&digits=6&period=30";
  return text;
}
