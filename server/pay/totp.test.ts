import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateTotpSecret, hotp, otpauthUrl, totpAt, verifyTotp } from "./totp.ts";

const SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii")); // 标准测试密钥

describe("totp", () => {
  it("base32 往返", () => {
    const raw = Buffer.from("12345678901234567890", "ascii");
    expect(base32Decode(base32Encode(raw)).equals(raw)).toBe(true);
  });

  it("HOTP 符合 RFC 4226 附录 D", () => {
    const key = Buffer.from("12345678901234567890", "ascii");
    expect([0, 1, 2, 3, 4].map((c) => hotp(key, c))).toEqual(["755224", "287082", "359152", "969429", "338314"]);
  });

  it("TOTP 符合 RFC 6238（59s / 1111111109s）", () => {
    expect(verifyTotp(SECRET, "287082", { at: 59_000 })).toBe(true);
    expect(verifyTotp(SECRET, "081804", { at: 1_111_111_109_000, window: 0 })).toBe(true);
    expect(verifyTotp(SECRET, "000000", { at: 59_000, window: 0 })).toBe(false);
  });

  it("容忍一个时间窗的漂移，但不接受更远", () => {
    const at = 1_700_000_000_000;
    const code = totpAt(SECRET, at);
    expect(verifyTotp(SECRET, code, { at, window: 1 })).toBe(true);
    expect(verifyTotp(SECRET, code, { at: at + 30_000, window: 1 })).toBe(true);
    expect(verifyTotp(SECRET, code, { at: at + 90_000, window: 1 })).toBe(false);
  });

  it("生成 32 位 base32 密钥与 otpauth 链接", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUrl(secret, "a@b.c")).toContain("otpauth://totp/");
  });
});
