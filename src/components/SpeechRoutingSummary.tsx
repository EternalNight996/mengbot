// Read-only summary of the three speech routes in effect. Shown in AI settings → Speech; values come from the effective
// routing (live /api/speech/routing with the config's effective fields as fallback) and never include a credential.
import { Mic, Phone, Volume2 } from "lucide-react";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { speechVoiceText, type SpeechRouteStatus, type SpeechRoutingView } from "@/lib/speech-routing";

const SOURCE_BADGE = "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium";
const MB_BADGE = "border-accent/35 bg-accent/15 text-accent-text";
const NEUTRAL_BADGE = "border-hairline/50 bg-raised text-ink-secondary";

function RouteRow({ routeKey, labelKey, route, icon: Icon }: {
  routeKey: "tts" | "asr" | "call";
  labelKey: LocaleKey;
  route: SpeechRouteStatus | null;
  icon: typeof Volume2;
}) {
  const brand = route?.source === "mb";
  const ready = Boolean(route?.ready);
  const statusKey: LocaleKey = !route
    ? "speech.route.notDetected"
    : ready
      ? "speech.route.ready"
      : route.configured
        ? "speech.route.notReady"
        : "speech.route.notConfigured";
  const voice = routeKey === "tts" ? speechVoiceText(route) : "";
  const modelLabel = route && route.modelLabel && route.modelLabel !== route.model ? route.modelLabel : "";
  return (
    <li data-speech-route={routeKey} data-route-source={route?.source ?? "unknown"} className="rounded-lg border border-hairline/35 bg-card/60 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-ink">
          <Icon size={14} aria-hidden="true" className={cn("shrink-0", brand ? "text-accent-text" : "text-ink-secondary")} />
          <span>{t(labelKey)}</span>
        </span>
        {route && <span data-speech-platform className={cn(SOURCE_BADGE, brand ? MB_BADGE : NEUTRAL_BADGE)}>{route.platformLabel}</span>}
        {!route && <span className={cn(SOURCE_BADGE, NEUTRAL_BADGE)}>{t("speech.route.notDetected")}</span>}
        <span data-speech-route-status={ready ? "ready" : route?.configured ? "not-ready" : "not-configured"} className={cn("ms-auto inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium", ready ? "text-success" : route?.configured ? "text-warning" : "text-ink-tertiary")}>
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", ready ? "bg-success" : route?.configured ? "bg-warning" : "bg-ink-tertiary/60")} />
          {t(statusKey)}
        </span>
      </div>
      {route && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-secondary">
          <code data-speech-model dir="ltr" className="max-w-full break-all rounded bg-inset px-1.5 py-0.5 font-mono text-[11.5px] text-ink">{route.model || "—"}</code>
          {modelLabel && <span data-speech-model-label className="text-[11px] text-ink-tertiary">{modelLabel}</span>}
          {voice && <span data-speech-voice className="break-words text-[11.5px] text-ink-secondary">{t("speech.route.voice", { voice })}</span>}
          {route.price && <span data-speech-price className="text-[11.5px] text-ink-tertiary">{route.price}</span>}
        </div>
      )}
      {route && !ready && route.reason && <p data-speech-reason role="note" className="mt-1.5 break-words text-[11.5px] leading-4 text-ink-secondary">{route.reason}</p>}
    </li>
  );
}

/** The three effective speech routes: read-aloud (TTS), voice input (ASR) and realtime calls. */
export function SpeechRoutingSummary({ routing, className }: { routing: SpeechRoutingView; className?: string }) {
  return (
    <section data-speech-routing data-speech-routing-live={routing.detected ? "true" : "false"} aria-label={t("speech.routing.title")} className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="text-[12px] font-medium text-ink-secondary">{t("speech.routing.title")}</div>
      <ul className="flex min-w-0 flex-col gap-1.5">
        <RouteRow routeKey="tts" labelKey="speech.route.tts" route={routing.tts} icon={Volume2} />
        <RouteRow routeKey="asr" labelKey="speech.route.asr" route={routing.asr} icon={Mic} />
        <RouteRow routeKey="call" labelKey="speech.route.call" route={routing.call} icon={Phone} />
      </ul>
      <p data-speech-mb-note className="break-words text-[11.5px] leading-4 text-ink-secondary">{t("speech.route.mbNote")}</p>
    </section>
  );
}
