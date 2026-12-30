import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** Friendly names for MCP plugin server ids; anything unknown falls back to its raw `#name`. */
const PLUGIN_LABEL_KEYS: Readonly<Record<string, LocaleKey>> = {
  jianying: "videoAssembly.app.jianying.name",
};

/** Friendly display name for a plugin id (for example jianying -> 剪映), or undefined when none is known. */
export function pluginDisplayName(name: string): string | undefined {
  const key = PLUGIN_LABEL_KEYS[name.trim().toLowerCase()];
  if (!key) return undefined;
  const label = t(key);
  return label && label !== key ? label : undefined;
}
