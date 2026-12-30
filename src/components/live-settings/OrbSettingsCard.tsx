import { useEffect, useState } from "react";

import type { LocaleKey } from "@/locales";
import type { OrbSettings } from "@/lib/jarvis-orb-state";
import { t } from "@/lib/i18n";
import { Switch } from "../SettingsPrimitives";
import { SettingsCard } from "./parts";

type OrbSwitchKey = "enabled" | "autoOrb" | "showWave" | "showCaptions" | "autoCollapse" | "alwaysOnTop";

const ORB_SWITCHES: ReadonlyArray<{ key: OrbSwitchKey; label: LocaleKey; help: LocaleKey }> = [
  { key: "enabled", label: "call.settings.basic.orbEnabled", help: "call.settings.basic.orbEnabledHelp" },
  { key: "autoOrb", label: "call.settings.basic.orbAutoOrb", help: "call.settings.basic.orbAutoOrbHelp" },
  { key: "showWave", label: "call.settings.basic.orbShowWave", help: "call.settings.basic.orbShowWaveHelp" },
  { key: "showCaptions", label: "call.settings.basic.orbShowCaptions", help: "call.settings.basic.orbShowCaptionsHelp" },
  { key: "autoCollapse", label: "call.settings.basic.orbAutoCollapse", help: "call.settings.basic.orbAutoCollapseHelp" },
  { key: "alwaysOnTop", label: "call.settings.basic.orbAlwaysOnTop", help: "call.settings.basic.orbAlwaysOnTopHelp" },
];

/**
 * Floating-bar preferences, persisted by main in userData/jarvis-orb.json. Every switch defaults ON (including for older
 * files that predate the field); toggling saves immediately through the desktop bridge, so the same settings are shared
 * by Settings -> AI voice and the Live call bar gear. Hidden in a browser preview where the bridge does not exist.
 */
export function OrbSettingsCard() {
  const [orb, setOrb] = useState<OrbSettings | null>(null);
  const [busy, setBusy] = useState<OrbSwitchKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bridge = typeof window === "undefined" ? undefined : window.ogb?.jarvis;
  const available = typeof bridge?.getSettings === "function" && typeof bridge?.updateSettings === "function";

  useEffect(() => {
    if (!available) return;
    let alive = true;
    void window.ogb?.jarvis?.getSettings?.().then((saved) => { if (alive && saved) setOrb(saved); }).catch(() => { if (alive) setError(t("call.settings.basic.orbSaveFailed")); });
    return () => { alive = false; };
  }, [available]);

  if (!available || !orb) return null;

  const toggle = async (key: OrbSwitchKey) => {
    if (busy) return;
    const previous = orb;
    const next = { ...orb, [key]: !orb[key] };
    setOrb(next);
    setBusy(key);
    setError(null);
    try {
      const saved = await window.ogb?.jarvis?.updateSettings?.({ [key]: next[key] });
      if (saved && typeof saved === "object") setOrb((current) => ({ ...(current ?? next), ...saved }));
    } catch {
      setOrb(previous);
      setError(t("call.settings.basic.orbSaveFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsCard title={t("call.settings.basic.orbCardTitle")} hint={t("call.settings.basic.orbCardHint")} data-live-orb-card>
      <div className="flex flex-col">
        {ORB_SWITCHES.map(({ key, label, help }) => (
          <div key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline/30 py-2 first:border-t-0 first:pt-0">
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t(label)}</div>
              <div className="text-[11px] leading-4 text-ink-tertiary">{t(help)}</div>
            </div>
            <Switch data-live-orb-switch={key} checked={orb[key] === true} disabled={busy !== null} aria-label={t(label)} aria-busy={busy === key} onClick={() => void toggle(key)} />
          </div>
        ))}
      </div>
      {error && <p role="alert" data-live-orb-error className="mt-2 text-[12px] text-danger">{error}</p>}
    </SettingsCard>
  );
}
