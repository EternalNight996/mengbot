// Pure payload builder for submitting a local community workbench to the market review queue.
// The market admin still validates the manifest with the shared contract; this only shapes the item fields.
import type { WorkbenchPackage } from "../../shared/workbench/index.ts";
export interface WorkbenchSubmissionListing { title?: string; summary?: string; category: string; tags: string[]; detail: string }
export interface WorkbenchSubmissionItem { kind: "workbench"; title: string; summary: string; category: string; tags: string[]; body: string; manifest: WorkbenchPackage }
export type WorkbenchSubmissionBuild = { ok: true; item: WorkbenchSubmissionItem } | { ok: false; fields: string[]; message: string }
const TAG_MAX = 24;
export function buildWorkbenchSubmission(manifest: WorkbenchPackage, listing: WorkbenchSubmissionListing): WorkbenchSubmissionBuild {
  const title = (listing.title ?? manifest.name).trim();
  const summary = (listing.summary ?? manifest.tagline).trim();
  const category = listing.category.trim();
  const detail = listing.detail.trim();
  const tags = [...new Set(listing.tags.map((tag) => tag.trim()).filter(Boolean))];
  const fields: string[] = [];
  if (!title || title.length > 80) fields.push("title");
  if (!summary || summary.length > 300) fields.push("summary");
  if (!category) fields.push("category");
  if (!detail) fields.push("detail");
  if (tags.length > 8 || tags.some((tag) => tag.length > TAG_MAX)) fields.push("tags");
  if (fields.length) return { ok: false, fields, message: "请完善商城资料：标题、摘要、分类、标签或详细说明不符合要求。" };
  return { ok: true, item: { kind: "workbench", title, summary, category, tags, body: detail, manifest } };
}
/** State shown to the author after submission/review. Unknown statuses stay unknown instead of pretending success. */
export function workbenchSubmissionState(item: { status?: string; rejectReason?: string; added?: { version?: string } | null } | null | undefined): { label: "draft" | "pending" | "approved" | "rejected" | "unknown"; version?: string; reason?: string } {
  const status = item?.status ?? "";
  if (status === "draft") return { label: "draft" };
  if (status === "pending_review" || status === "pending") return { label: "pending" };
  if (status === "approved") return { label: "approved", ...(item?.added?.version ? { version: item.added.version } : {}) };
  if (status === "rejected") return { label: "rejected", ...(item?.rejectReason ? { reason: item.rejectReason } : {}) };
  return { label: "unknown" };
}
