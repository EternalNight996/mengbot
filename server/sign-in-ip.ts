// Who may reach the sign-in screens, by address. Config holds exact addresses or CIDR blocks; loopback always
// passes so the desktop that runs the server can never lock itself out.
import { isIP } from "node:net";

function strip(value: string): string {
  let ip = value.trim();
  if (ip.startsWith("[")) {
    const end = ip.indexOf("]");
    if (end > 0) ip = ip.slice(1, end);
  }
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return ip;
}

export function isLoopbackAddress(value: string): boolean {
  const ip = strip(value);
  if (ip === "::1") return true;
  if (isIP(ip) !== 4) return false;
  const first = Number(ip.split(".")[0]);
  return first === 127;
}

function v4(value: string): number | null {
  if (isIP(value) !== 4) return null;
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function v6(value: string): bigint | null {
  if (isIP(value) !== 6) return null;
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0]!.split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1]!.split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array.from({ length: missing }, () => "0"), ...tail];
  let out = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    out = (out << 16n) | BigInt(parseInt(group, 16));
  }
  return out;
}

function matchesCidr(ip: string, block: string): boolean {
  const [address, prefixText] = block.split("/");
  if (!address || prefixText === undefined) return false;
  const prefix = Number(prefixText);
  if (!Number.isInteger(prefix)) return false;
  const family = isIP(address);
  if (family !== isIP(ip)) return false;
  if (family === 4) {
    if (prefix < 0 || prefix > 32) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (v4(ip)! & mask) === (v4(address)! & mask);
  }
  if (prefix < 0 || prefix > 128) return false;
  const bits = 128 - prefix;
  const mask = bits === 128 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(bits)) - 1n);
  return (v6(ip)! & mask) === (v6(address)! & mask);
}

/** No rules means the address list is not in use; loopback is always welcome. */
export function signInIpAllowed(source: string, rules: readonly string[]): boolean {
  const ip = strip(source);
  if (isLoopbackAddress(ip)) return true;
  const entries = rules.map((rule) => rule.trim()).filter(Boolean);
  if (entries.length === 0) return true;
  if (!isIP(ip)) return false;
  return entries.some((entry) => (entry.includes("/") ? matchesCidr(ip, entry) : strip(entry) === ip));
}
