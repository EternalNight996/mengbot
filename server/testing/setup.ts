// Every test file gets a throwaway home, so DATA_DIR (~/.mengbot) never touches the real one;
// os.homedir() reads HOME / USERPROFILE at call time, and this runs before server/config.ts is imported.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach } from "vitest";

import { removeTempDir } from "./cleanup.ts";

const home = mkdtempSync(join(tmpdir(), "mengbot-test-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
// MB_DATA_DIR must never escape the throwaway home the suite deletes.
delete process.env.MB_DATA_DIR;
// Do not let a developer's Hermes global config path leak into per-test homes.
delete process.env.HERMES_HOME;
// Named explicitly although homedir() already covers it: the device tests delete this directory wholesale.
process.env.MB_COMPANION_DIR = join(home, ".mengbot-companion");

// Product code follows navigator.language; pin it so English assertions do not depend on the host locale.
Object.defineProperty(globalThis.navigator, "language", { value: "en", configurable: true });

// Formatting with no explicit locale follows the machine: a zh-CN host renders "15:40" and "星期一", so assertions on
// English copy ("3:40 PM", "Monday") failed on every non-English computer. Implicit locale calls get en-US here; code
// that passes a locale, or a test that pins one, is untouched.
const TEST_LOCALE = "en-US";
const implicitLocale = (locales: unknown) => locales === undefined || (Array.isArray(locales) && locales.length === 0);
type LocaleMethod = (locales?: unknown, options?: unknown) => string;
type LocaleAware = Record<string, LocaleMethod>;
const pinMethod = (proto: LocaleAware, name: string) => {
  const original = proto[name];
  if (typeof original !== "function") return;
  proto[name] = function (this: unknown, locales?: unknown, options?: unknown) {
    return original.call(this, implicitLocale(locales) ? TEST_LOCALE : locales, options);
  };
};
for (const name of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]) {
  pinMethod(Date.prototype as unknown as LocaleAware, name);
}
pinMethod(Number.prototype as unknown as LocaleAware, "toLocaleString");

// The same for the Intl constructors, which ignore the prototype methods above.
type IntlCtor = (new (locales?: unknown, options?: unknown) => object) & { prototype: object; supportedLocalesOf?: unknown };
const pinIntl = (key: "DateTimeFormat" | "NumberFormat" | "ListFormat" | "RelativeTimeFormat" | "Collator") => {
  const table = Intl as unknown as Record<string, IntlCtor>;
  const Real = table[key];
  if (typeof Real !== "function") return;
  const Pinned = function (this: unknown, locales?: unknown, options?: unknown) {
    return new Real(implicitLocale(locales) ? TEST_LOCALE : locales, options);
  } as unknown as IntlCtor;
  Pinned.prototype = Real.prototype;
  Pinned.supportedLocalesOf = Real.supportedLocalesOf;
  table[key] = Pinned;
};
for (const key of ["DateTimeFormat", "NumberFormat", "ListFormat", "RelativeTimeFormat", "Collator"] as const) pinIntl(key);

// Windows will not remove a directory holding an open SQLite database: close it before the reset.
const { closeMessageDb } = await import("../message/message-db.ts");
afterEach(closeMessageDb);

// Windows holds a live process's cwd, and a just-killed CLI lets go a beat after the kill returns.
afterAll(async () => {
  closeMessageDb();
  await removeTempDir(home);
});
