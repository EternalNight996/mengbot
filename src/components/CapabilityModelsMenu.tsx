import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Image as ImageIcon, LockKeyhole, MessageSquare, Mic, Phone, ScanSearch, Sparkles, Video, Volume2 } from "lucide-react";

import { api, useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { catalogRows, type AiCatalogResponse } from "@/lib/ai-capabilities";
import type { AiCapabilityId } from "../../shared/ai-settings";
import type { LocaleKey } from "@/locales";
import { speechRouteText, useSpeechRouting, type SpeechRouteStatus } from "@/lib/speech-routing";

const ORDER: readonly AiCapabilityId[] = ["chat", "image", "video", "call", "tts", "asr", "judge"];
const LABEL: Record<AiCapabilityId, LocaleKey> = {
  chat: "settings.ai.capability.chat",
  image: "settings.ai.capability.image",
  video: "settings.ai.capability.video",
  call: "settings.ai.capability.call",
  tts: "settings.ai.capability.tts",
  asr: "settings.ai.capability.asr",
  judge: "settings.ai.capability.judge",
};
const ICON = {
  chat: MessageSquare,
  image: ImageIcon,
  video: Video,
  call: Phone,
  tts: Volume2,
  asr: Mic,
  judge: ScanSearch,
};

function short(id: string | undefined): string {
  return (id ?? "").replace(/^(mb|own):/, "");
}

/** Read-only capability assignment summary for the bot header: chat + the five tool capabilities. */
export function CapabilityModelsMenu() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<AiCatalogResponse | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const force = Boolean(state.config?.ai?.takeover && state.config.ai.forceTakeover);
  const routing = useSpeechRouting(state.config);

  useEffect(() => {
    void Promise.resolve(api<AiCatalogResponse>("/api/ai-models"))
      .then((next) => { if (next) setCatalog(next); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const labels = useMemo(() => {
    const out = new Map<string, string>();
    const caps = catalog?.capabilities;
    if (!caps) return out;
    // Canonical tts/asr shelves, with the legacy nested `voice` response read only when a new key is absent.
    for (const capability of ORDER) {
      for (const entry of catalogRows(caps, capability)) out.set(entry.id, entry.label || entry.model);
    }
    return out;
  }, [catalog]);

  const routeValue = (route: SpeechRouteStatus | null) => !route
    ? t("speech.route.notDetected")
    : route.ready
      ? speechRouteText(route)
      : route.reason || speechRouteText(route);
  type CapabilityRow = { key: string; capability: AiCapabilityId; label: string; value: string; title?: string; brand: boolean; forced: boolean; icon?: typeof Mic };
  const rows: CapabilityRow[] = [];
  for (const capability of ORDER) {
    // Read aloud and voice input are their own rows and read their actual routes. Neither is emitted twice.
    if (capability === "tts") {
      rows.push({ key: "tts", capability, label: t("chat.capabilityRow.tts"), value: routeValue(routing.tts), title: routing.tts?.reason, brand: routing.tts?.source === "mb", forced: false, icon: Volume2 });
      continue;
    }
    if (capability === "asr") {
      rows.push({ key: "asr", capability, label: t("chat.capabilityRow.asr"), value: routeValue(routing.asr), title: routing.asr?.reason, brand: routing.asr?.source === "mb", forced: false, icon: Mic });
      continue;
    }
    if (capability === "call" && routing.call) {
      const call = routing.call;
      rows.push({
        key: "call", capability, label: t("chat.capabilityRow.call"),
        value: `${call.platformLabel}${call.model ? ` · ${call.model}` : ""}`, title: call.reason,
        brand: call.source === "mb", forced: false, icon: Phone,
      });
      continue;
    }
    const choice = state.config?.ai?.caps?.[capability];
    const fixed = choice?.mode === "fixed" ? choice.modelId : undefined;
    const assigned = state.config?.ai?.assigned?.[capability];
    const label = fixed
      ? labels.get(fixed) ?? short(fixed)
      : force && assigned
        ? labels.get(assigned) ?? short(assigned)
        : force
          ? t("chat.forceTakeoverModel")
          : t("settings.ai.auto");
    rows.push({ key: capability, capability, label: t(LABEL[capability]), value: label, forced: force, brand: force });
  }

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        data-capability-models
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((next) => !next)}
        className="flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-card px-2.5 text-[12px] text-ink-secondary transition-colors hover:border-accent/40 hover:text-ink"
      >
        {force ? <LockKeyhole size={13} aria-hidden="true" className="text-accent-text" /> : <Sparkles size={13} aria-hidden="true" />}
        <span className="max-w-24 truncate">{t("chat.capabilityModels")}</span>
        <ChevronDown size={12} aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="listbox"
          style={{ backgroundColor: "var(--color-app)" }}
          className="absolute end-0 top-full z-[90] mt-1.5 w-80 max-w-[min(22rem,calc(100vw-1rem))] rounded-xl border border-hairline/60 p-1.5 shadow-[0_18px_50px_rgba(0,0,0,.45)]"
        >
          {rows.map(({ key, capability, label, value, title, forced, brand, icon }) => {
            const Icon = icon ?? ICON[capability];
            const speechRow = key === "tts" || key === "asr" || key === "call";
            return (
              <div key={key} data-capability-row={key} className="flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-raised">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-ink-secondary"><Icon size={13} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{speechRow ? label : t(LABEL[capability])}</span>
                <span dir="ltr" className={cn("min-w-0 text-end text-[11px] leading-4", speechRow ? "max-w-[62%] break-all" : "max-w-36 shrink-0 truncate", brand || forced ? "text-accent-text" : "text-ink-tertiary")} title={title || value}>{value}</span>
              </div>
            );
          })}
          <p className="px-2.5 pb-1 pt-1.5 text-[10.5px] leading-4 text-ink-tertiary">{t("chat.capabilityModelsHint")}</p>
        </div>
      )}
    </div>
  );
}
