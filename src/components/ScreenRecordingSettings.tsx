import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { Card } from "./SettingsPrimitives";

type SettingsBridge = {
  get(): Promise<QuickRecordSettingsView | null>;
  set(patch: Partial<QuickRecordSettings>): Promise<QuickRecordSettingsView | null>;
};

/** The main preload exposes quickRecordSettings; older desktop builds only had the methods nested under quickRecord. */
export function recordSettingsBridge(): SettingsBridge | null {
  if (typeof window === "undefined") return null;
  const ogb = window.ogb;
  const direct = ogb?.quickRecordSettings;
  if (direct && typeof direct.get === "function" && typeof direct.set === "function") return direct;
  const record = ogb?.quickRecord;
  if (record && typeof record.getSettings === "function" && typeof record.setSettings === "function") {
    return { get: () => record.getSettings!(), set: (patch) => record.setSettings!(patch) };
  }
  return null;
}

export function screenRecordingSettingsAvailable(): boolean {
  return recordSettingsBridge() !== null;
}

const RESOLUTIONS: Array<{ id: QuickRecordResolution; labelKey: LocaleKey }> = [
  { id: "original", labelKey: "settings.screenRecording.resolution.original" },
  { id: "720p", labelKey: "settings.screenRecording.resolution.720p" },
  { id: "1080p", labelKey: "settings.screenRecording.resolution.1080p" },
  { id: "1440p", labelKey: "settings.screenRecording.resolution.1440p" },
  { id: "2160p", labelKey: "settings.screenRecording.resolution.2160p" },
  { id: "4320p", labelKey: "settings.screenRecording.resolution.4320p" },
];
const FRAME_RATES: Array<{ id: 30 | 60; labelKey: LocaleKey }> = [
  { id: 30, labelKey: "settings.screenRecording.fps.30" },
  { id: 60, labelKey: "settings.screenRecording.fps.60" },
];
const QUALITIES: Array<{ id: QuickRecordQuality; labelKey: LocaleKey; hintKey: LocaleKey }> = [
  { id: "standard", labelKey: "settings.screenRecording.quality.standard", hintKey: "settings.screenRecording.quality.standardHint" },
  { id: "high", labelKey: "settings.screenRecording.quality.high", hintKey: "settings.screenRecording.quality.highHint" },
  { id: "small", labelKey: "settings.screenRecording.quality.small", hintKey: "settings.screenRecording.quality.smallHint" },
];

function Option({ selected, disabled, onClick, children, title, setting, value, testId }: {
  selected: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode; title?: string; setting: string; value: string | number; testId: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      title={title}
      data-recording-setting={setting}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "h-8 rounded-lg border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 disabled:cursor-default disabled:opacity-60",
        selected ? "border-accent bg-accent text-white" : "border-hairline/60 bg-ink/[0.04] text-ink-secondary hover:bg-control hover:text-ink",
      )}
      data-value={value}
    >
      {children}
    </button>
  );
}

/**
 * Settings → 录屏. Shared by the advanced sidebar section and simple mode's General page. Reads/writes the same
 * validated, persisted quick-record-settings.json through preload IPC as the overlay's "⚙ 录屏设置" panel.
 * Absent when the bridge is absent (plain browser), and never keeps a second copy of the preferences.
 */
export function ScreenRecordingSettings() {
  const [view, setView] = useState<QuickRecordSettingsView | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  const request = useRef(0);

  useEffect(() => {
    alive.current = true;
    const api = recordSettingsBridge();
    if (!api) return;
    api.get().then((next) => { if (alive.current && next) { setView(next); setError(false); } })
      .catch(() => { if (alive.current) setError(true); });
    return () => { alive.current = false; };
  }, []);

  const apply = async (patch: Partial<QuickRecordSettings>, key: string) => {
    const api = recordSettingsBridge();
    if (!api || !view || pending) return;
    const token = ++request.current;
    setPending(key);
    setError(false);
    try {
      const next = await api.set(patch);
      if (!alive.current || token !== request.current) return;
      if (next) setView(next);
      else setError(true);
    } catch {
      if (alive.current && token === request.current) setError(true);
    } finally {
      if (alive.current && token === request.current) setPending(null);
    }
  };

  if (!recordSettingsBridge()) return null;
  const formatMbps = (bits: number) => String(Math.round(bits / 10_000) / 100);
  const examples = (view?.bitrateExamples ?? []).map((example) => t("settings.screenRecording.bitrateExample", { label: example.label, bitrate: formatMbps(example.videoBitsPerSecond) })).join(" / ");
  return (
    <Card title={t("settings.screenRecording.title")} subtitle={t("settings.screenRecording.subtitle")}>
      {!view ? (
        <div role="status" className="text-[13px] text-ink-secondary">{error ? t("settings.screenRecording.saveError") : t("settings.screenRecording.loading")}</div>
      ) : (
        <div className="flex flex-col gap-4" data-screen-recording-settings data-recording-summary={view.summary}>
          <div role="group" aria-labelledby="screen-recording-quality-group" className="flex flex-col gap-2">
            <div id="screen-recording-quality-group" className="text-[13px] font-medium text-ink">{t("settings.screenRecording.qualityGroup")}</div>
            <div className="flex flex-col gap-3 border-l-2 border-hairline/60 pl-3">
              <div>
                <div id="screen-recording-resolution" className="text-[13px] font-medium text-ink-secondary">{t("settings.screenRecording.resolution")}</div>
                <div role="radiogroup" aria-labelledby="screen-recording-resolution" className="mt-2 flex flex-wrap gap-2">
                  {RESOLUTIONS.map((option) => (
                    <Option key={option.id} setting="resolution" value={option.id} testId={`recording-resolution-${option.id}`} selected={view.resolution === option.id} disabled={pending !== null} onClick={() => void apply({ resolution: option.id }, "resolution")} title={option.id === "4320p" ? t("settings.screenRecording.resolution.experimental8k") : t("settings.screenRecording.resolution.hint")}>
                      {t(option.labelKey)}
                    </Option>
                  ))}
                </div>
                <p data-testid="recording-8k-warning" className="mt-2 text-[12px] leading-relaxed text-warning">{t("settings.screenRecording.resolution.experimental8k")}</p>
              </div>
              <div>
                <div id="screen-recording-quality" className="text-[13px] font-medium text-ink-secondary">{t("settings.screenRecording.quality")}</div>
                <div role="radiogroup" aria-labelledby="screen-recording-quality" className="mt-2 flex flex-wrap gap-2">
                  {QUALITIES.map((option) => (
                    <Option key={option.id} setting="quality" value={option.id} testId={`recording-quality-${option.id}`} selected={view.quality === option.id} disabled={pending !== null} onClick={() => void apply({ quality: option.id }, "quality")} title={t(option.hintKey)}>
                      {t(option.labelKey)}
                    </Option>
                  ))}
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t(QUALITIES.find((option) => option.id === view.quality)?.hintKey ?? "settings.screenRecording.quality.standardHint")}</p>
              </div>
            </div>
          </div>
          <div>
            <div id="screen-recording-fps" className="text-[13px] font-medium text-ink">{t("settings.screenRecording.fps")}</div>
            <div role="radiogroup" aria-labelledby="screen-recording-fps" className="mt-2 flex flex-wrap gap-2">
              {FRAME_RATES.map((option) => (
                <Option key={option.id} setting="fps" value={option.id} testId={`recording-fps-${option.id}`} selected={view.fps === option.id} disabled={pending !== null} onClick={() => void apply({ fps: option.id }, "fps")} title={t("settings.screenRecording.fps.hint")}>
                  {t(option.labelKey)}
                </Option>
              ))}
            </div>
          </div>
          <div className="rounded-lg bg-ink/[0.04] px-3 py-2.5 text-[12px] leading-relaxed text-ink-secondary">
            <div data-testid="recording-settings-summary" role="status" className="font-medium text-ink">
              {t("settings.screenRecording.summary", { summary: view.summary, examples, crf: view.transcode.crf, preset: view.transcode.preset })}
            </div>
            <div className="mt-1">{t("settings.screenRecording.resolution.hint")}</div>
            <div className="mt-1">{t("settings.screenRecording.fps.hint")}</div>
            <div className="mt-1">{t("settings.screenRecording.overrideHint")}</div>
            <div className="mt-1">{t("settings.screenRecording.audioNote")}</div>
          </div>
          <div className="flex items-center gap-2 text-[12px] text-ink-secondary">
            <span>{t("settings.screenRecording.default")}</span>
            {pending && <span role="status">{t("settings.screenRecording.saving")}</span>}
            {error && <span role="alert" className="text-danger">{t("settings.screenRecording.saveError")}</span>}
          </div>
        </div>
      )}
    </Card>
  );
}
