// A picture or a clip is booked as its own usage row while the turn that asked for it is still running. It has no
// turnId, steps or timing of its own: it is a media charge, not an AI turn. Older rows may also carry a placeholder or
// missing model/quantity; those are marked so the UI never presents them as recorded fact.
import { LEGACY_IMAGE_PLACEHOLDER_MODELS, type TraceMedia } from "../../shared/usage-trace.ts";

export interface MediaRowShape {
  driverKind: string;
  model: string;
  unit?: string;
  units?: number;
  turnId?: string;
}

/** What a standalone picture/video ledger row measured, or undefined for an AI turn or another kind of row. */
export function mediaOfRow(row: MediaRowShape): TraceMedia | undefined {
  if (row.turnId) return undefined;
  const kind = row.driverKind === "video" ? "video" : row.driverKind === "image" ? "image" : undefined;
  if (!kind) return undefined;
  const units = typeof row.units === "number" && Number.isFinite(row.units) && row.units > 0 ? row.units : 0;
  let legacy: TraceMedia["legacy"];
  if (kind === "image") {
    if (!row.model) legacy = "missing-model";
    else if (LEGACY_IMAGE_PLACEHOLDER_MODELS.has(row.model)) legacy = "placeholder-model";
  } else if (!row.model && units <= 0) legacy = "incomplete";
  else if (!row.model) legacy = "missing-model";
  else if (units <= 0) legacy = "missing-quantity";
  return { kind, unit: kind === "image" ? "image" : "second", units, ...(legacy ? { legacy } : {}) };
}

export function isLegacyMediaRow(row: MediaRowShape): boolean {
  return mediaOfRow(row)?.legacy !== undefined;
}
