import { Check } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LiveSettings, LiveVoiceTrack } from "../../../shared/live-call-wire";
import { activeVoiceTrack, lineFor, LIVE_VOICE_TRACKS } from "./model";

const TRACK_NAME = { seeduplex: "call.settings.track.seeduplex", moss: "call.settings.track.moss" } as const;
const TRACK_GLYPH = { seeduplex: "豆", moss: "M" } as const;

/**
 * The two voice-line cards: 豆包 Seeduplex and MOSS. The active line carries a live badge. On the Character tab the
 * cards pick which track's set is being edited; on the Voice tab they describe the real line that is speaking now.
 */
export function TrackCards({ live, variant, selectedTrack, onSelect }: {
  live: LiveSettings;
  variant: "role" | "voice";
  selectedTrack?: LiveVoiceTrack;
  onSelect?: (track: LiveVoiceTrack) => void;
}) {
  const activeTrack = activeVoiceTrack(live);
  return (
    <div className="grid gap-2.5 sm:grid-cols-2" data-live-track-cards={variant}>
      {LIVE_VOICE_TRACKS.map((track) => {
        const isActive = activeTrack === track;
        const selected = selectedTrack === track;
        const line = variant === "voice" ? lineFor(track, live) : null;
        const className = cn(
          "relative flex w-full min-w-0 flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors",
          onSelect && "cursor-pointer hover:border-accent-border hover:bg-accent/[0.06]",
          selected ? "border-accent bg-accent/[0.09]" : isActive ? "border-accent-border/70 bg-card/75" : "border-hairline/50 bg-card/40",
        );
        const content = (
          <>
            <span className="flex min-w-0 items-center gap-2.5">
              <span className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold",
                track === "seeduplex" ? "bg-accent/15 text-accent" : "bg-violet-500/15 text-violet-400",
              )} aria-hidden="true">{TRACK_GLYPH[track]}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold leading-5 text-ink">{t(TRACK_NAME[track])}</span>
                {line ? (
                  <span className="block truncate text-[11.5px] leading-4 text-ink-secondary" title={`${line.providerName} · ${line.model}`}>{line.providerName} · {line.model}</span>
                ) : (
                  <span className="block text-[11.5px] leading-4 text-ink-secondary">{t(track === "seeduplex" ? "call.settings.track.seeduplexDesc" : "call.settings.track.mossDesc")}</span>
                )}
              </span>
              {selected && onSelect && <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />}
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              {isActive ? (
                <span data-live-track-active={track} className="rounded-full border border-accent-border bg-accent/15 px-2 py-0.5 text-[10.5px] font-medium leading-4 text-accent">
                  {t(variant === "role" ? "call.settings.track.current" : "call.settings.voice.lineCurrent")}
                </span>
              ) : (
                <span className="rounded-full border border-hairline/60 bg-control/60 px-2 py-0.5 text-[10.5px] leading-4 text-ink-tertiary">
                  {t(variant === "role" ? "call.settings.track.standby" : "call.settings.voice.lineStandby")}
                </span>
              )}
            </span>
          </>
        );
        return onSelect ? (
          <button key={track} type="button" data-live-track={track} aria-pressed={selected} onClick={() => onSelect(track)} className={className}>
            {content}
          </button>
        ) : (
          <div key={track} data-live-track={track} data-live-track-current={isActive ? "true" : "false"} className={className}>
            {content}
          </div>
        );
      })}
    </div>
  );
}