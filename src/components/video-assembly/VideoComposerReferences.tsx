import { Plug, Sparkles, X } from "lucide-react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** What kind of capability a workbench reference points at: a connected app (MCP) or a skill/CLI guided by the assistant. */
export type VideoReferenceKind = "plugin" | "skill";

/** One reference chip attached to the video workbench composer before the message is sent. */
export interface VideoComposerReference {
  id: string;
  kind: VideoReferenceKind;
  labelKey: LocaleKey;
  detailKey: LocaleKey;
}

/** Coloured reference token inside the composer: plugin apps are amber, skills are violet (plus icon and word). */
export function VideoReferenceChip({ reference, onRemove }: { reference: VideoComposerReference; onRemove: () => void }) {
  const plugin = reference.kind === "plugin";
  const Icon = plugin ? Plug : Sparkles;
  const name = t(reference.labelKey);
  return (
    <span
      data-video-ref={reference.id}
      data-video-ref-kind={reference.kind}
      title={t(reference.detailKey)}
      className={"inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-full border pl-2 pr-1 text-[11.5px] font-semibold " + (plugin ? "border-[#f59e0b]/45 bg-[#f59e0b]/15 text-[#fbbf24]" : "border-[#a78bfa]/45 bg-[#8b5cf6]/15 text-[#c4b5fd]")}
    >
      <Icon size={12} aria-hidden="true" className="shrink-0" />
      <span className="max-w-[140px] truncate">{name}</span>
      <span className={"rounded-full px-1.5 py-px text-[10px] font-medium leading-none " + (plugin ? "bg-[#f59e0b]/20 text-[#fde68a]" : "bg-[#a78bfa]/20 text-[#ede9fe]")}>
        {t(plugin ? "videoAssembly.ref.kind.plugin" : "videoAssembly.ref.kind.skill")}
      </span>
      <button
        type="button"
        data-video-ref-remove={reference.id}
        aria-label={t("videoAssembly.ref.remove", { name })}
        onClick={onRemove}
        className="grid size-[18px] shrink-0 place-items-center rounded-full opacity-70 transition-colors hover:bg-black/25 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]"
      >
        <X size={11} aria-hidden="true" />
      </button>
    </span>
  );
}
