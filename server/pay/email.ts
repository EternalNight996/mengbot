/**
 * Pragmatic address check for every pay surface. The old "/^[^\s@]+@[^\s@]+\.[^\s@]+$/" accepted
 * "<img onerror=...>@x.co"; escaping is still the real XSS fix, but an address should not carry markup.
 */
export function isEmailAddress(value: string | undefined | null): boolean {
  const text = String(value ?? "").trim();
  if (!text || text.length > 254 || /[\s<>"']/.test(text)) return false;
  const at = text.indexOf("@");
  if (at <= 0 || at !== text.lastIndexOf("@")) return false;
  const domain = text.slice(at + 1);
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".") && !domain.includes("..");
}
