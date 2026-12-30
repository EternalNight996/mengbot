import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { ReferenceChip } from "@/components/workbench/ReferenceChip";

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
  return (
    <ReferenceChip
      attributes="video"
      reference={{ id: reference.id, kind: reference.kind, name: t(reference.labelKey), detail: t(reference.detailKey) }}
      onRemove={onRemove}
    />
  );
}
