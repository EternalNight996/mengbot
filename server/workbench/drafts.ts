// Local community workbench drafts. Plain declarative manifests only; nothing here is signed or uploaded.
// Stored atomically in DATA_DIR/workbench-drafts.json. Once a version has been bound by a task its bytes are frozen.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../atomic.ts';
import {
  validateWorkbenchPackage, WORKBENCH_FORMAT_VERSION_COMMUNITY, WORKBENCH_MANIFEST_V2_MAX_BYTES,
  type WorkbenchHostFacts, type WorkbenchIssue, type WorkbenchPackage,
} from '../../shared/workbench/contract.ts';
import { canonicalWorkbenchJson } from '../../shared/workbench/release-signing.ts';

const FILE = 'workbench-drafts.json';
export const MAX_WORKBENCH_DRAFTS = 50;

export interface WorkbenchDraftRecord {
  id: string;
  manifest: WorkbenchPackage;
  updatedAt: string;
  revision: number;
  /** version -> sha256(canonical manifest) recorded when a task first bound that version. */
  bound: Record<string, string>;
}
export interface WorkbenchDraftView {
  manifest: unknown;
  valid: boolean;
  issues?: WorkbenchIssue[];
  updatedAt: string;
  revision: number;
}
export type DraftSaveResult =
  | { ok: true; id: string; revision: number }
  | { ok: false; status: number; code: 'draft_invalid' | 'id_reserved' | 'version_in_use' | 'draft_limit' | 'store_unavailable'; error: string; issues?: WorkbenchIssue[] };

interface StoredDoc { format: 'mengbot.workbench.drafts'; version: 1; drafts: WorkbenchDraftRecord[]; }
const EMPTY: StoredDoc = { format: 'mengbot.workbench.drafts', version: 1, drafts: [] };
const canonical = (manifest: unknown): string => canonicalWorkbenchJson(manifest);
const digest = (manifest: unknown): string => createHash('sha256').update(canonical(manifest), 'utf8').digest('hex');

export class WorkbenchDraftsStore {
  private readonly path: string;
  private readonly dataDir: string;
  private readonly facts: WorkbenchHostFacts;
  private readonly reserved: (id: string) => boolean;
  private readonly now: () => number;
  constructor(input: { dataDir: string; facts: WorkbenchHostFacts; reserved: (id: string) => boolean; now?: () => number }) {
    this.dataDir = input.dataDir; this.path = join(input.dataDir, FILE); this.facts = input.facts; this.reserved = input.reserved; this.now = input.now ?? Date.now;
  }

  private readDoc(): StoredDoc {
    try {
      if (!existsSync(this.path)) return { ...EMPTY, drafts: [] };
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<StoredDoc>;
      if (!raw || raw.format !== EMPTY.format || raw.version !== 1 || !Array.isArray(raw.drafts)) return { ...EMPTY, drafts: [] };
      const drafts: WorkbenchDraftRecord[] = [];
      for (const entry of raw.drafts) {
        if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.manifest || typeof entry.manifest !== 'object') continue;
        if (entry.id === '__proto__' || entry.id === 'constructor' || entry.id === 'prototype') continue;
        drafts.push({ id: entry.id, manifest: entry.manifest as WorkbenchPackage, updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '', revision: Number.isInteger(entry.revision) && entry.revision > 0 ? entry.revision : 1, bound: entry.bound && typeof entry.bound === 'object' && !Array.isArray(entry.bound) ? Object.fromEntries(Object.entries(entry.bound).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {} });
      }
      return { format: EMPTY.format, version: 1, drafts };
    } catch { return { ...EMPTY, drafts: [] }; }
  }

  private writeDoc(doc: StoredDoc): void { mkdirSync(this.dataDir, { recursive: true }); writeFileAtomic(this.path, `${JSON.stringify(doc, null, 2)}\n`); }

  /** Host-facts validation for one untrusted candidate manifest. */
  validate(input: unknown): { ok: true; value: WorkbenchPackage } | { ok: false; issues: WorkbenchIssue[] } {
    let bytes = 0; try { bytes = Buffer.byteLength(JSON.stringify(input) ?? '', 'utf8'); } catch { return { ok: false, issues: [{ path: '', code: 'type', message: 'Workbench package must be JSON data.' }] }; }
    if (bytes > WORKBENCH_MANIFEST_V2_MAX_BYTES) return { ok: false, issues: [{ path: '', code: 'limit', message: `Workbench manifest must be at most ${WORKBENCH_MANIFEST_V2_MAX_BYTES} bytes, got ${bytes}.` }] };
    const result = validateWorkbenchPackage(input, this.facts);
    if (result.ok && result.value.formatVersion !== WORKBENCH_FORMAT_VERSION_COMMUNITY) return { ok: false, issues: [{ path: 'formatVersion', code: 'unsupported', message: 'Local drafts must be formatVersion 2 community manifests.' }] };
    return result;
  }

  list(): WorkbenchDraftView[] {
    return this.readDoc().drafts.map((entry): WorkbenchDraftView => {
      const checked = this.validate(entry.manifest);
      return checked.ok ? { manifest: entry.manifest, valid: true, updatedAt: entry.updatedAt, revision: entry.revision } : { manifest: entry.manifest, valid: false, issues: checked.issues, updatedAt: entry.updatedAt, revision: entry.revision };
    });
  }

  save(id: string, input: unknown): DraftSaveResult {
    const checked = this.validate(input);
    if (!checked.ok) return { ok: false, status: 422, code: 'draft_invalid', error: 'The workbench draft is not valid.', issues: checked.issues };
    const manifest = checked.value;
    if (manifest.id !== id) return { ok: false, status: 422, code: 'draft_invalid', error: 'Draft id must match manifest.id.', issues: [{ path: 'id', code: 'value', message: 'Draft id must match manifest.id.' }] };
    if (this.reserved(id)) return { ok: false, status: 409, code: 'id_reserved', error: `Workbench id "${id}" is reserved by a built-in or installed official workbench.` };
    const doc = this.readDoc(); const existing = doc.drafts.find((entry) => entry.id === id);
    const next = canonical(manifest);
    const frozen = existing?.bound?.[manifest.version];
    if (existing && frozen && frozen !== digest(manifest)) return { ok: false, status: 409, code: 'version_in_use', error: `Version ${manifest.version} of "${id}" is already bound by a task; bump the version before changing its content.` };
    if (!existing && doc.drafts.length >= MAX_WORKBENCH_DRAFTS) return { ok: false, status: 409, code: 'draft_limit', error: `At most ${MAX_WORKBENCH_DRAFTS} local drafts are allowed.` };
    const revision = existing && existing.manifest && canonical(existing.manifest) === next ? existing.revision : (existing?.revision ?? 0) + 1;
    const record: WorkbenchDraftRecord = { id, manifest, updatedAt: new Date(this.now()).toISOString(), revision, bound: existing?.bound ?? {} };
    doc.drafts = [...doc.drafts.filter((entry) => entry.id !== id), record].sort((a, b) => a.id.localeCompare(b.id));
    try { this.writeDoc(doc); } catch { return { ok: false, status: 503, code: 'store_unavailable', error: 'Local drafts could not be saved right now.' }; }
    return { ok: true, id, revision };
  }

  remove(id: string): { ok: true } | { ok: false; status: number; code: 'draft_unknown' | 'draft_in_use' | 'store_unavailable'; error: string } {
    const doc = this.readDoc(); const existing = doc.drafts.find((entry) => entry.id === id);
    if (!existing) return { ok: false, status: 404, code: 'draft_unknown', error: 'No such local draft.' };
    if (Object.keys(existing.bound ?? {}).length > 0) return { ok: false, status: 409, code: 'draft_in_use', error: 'This draft has versions bound to tasks and cannot be deleted.' };
    doc.drafts = doc.drafts.filter((entry) => entry.id !== id);
    try { this.writeDoc(doc); } catch { return { ok: false, status: 503, code: 'store_unavailable', error: 'Local drafts could not be updated right now.' }; }
    return { ok: true };
  }

  /** Freeze the exact manifest bytes a task just bound. Missing/older drafts are ignored (binding resolution still fails closed). */
  markBound(id: string, version: string): void {
    const doc = this.readDoc(); const existing = doc.drafts.find((entry) => entry.id === id);
    if (!existing || existing.manifest.version !== version || existing.bound[version]) return;
    existing.bound[version] = digest(existing.manifest);
    try { this.writeDoc(doc); } catch { /* binding itself remains persisted in the task store */ }
  }

  /** Valid local entries for the host catalog and bound resolution. Invalid drafts never enter the catalog. */
  active(): Array<{ id: string; manifest: WorkbenchPackage }> {
    return this.readDoc().drafts.flatMap((entry) => { const checked = this.validate(entry.manifest); return checked.ok ? [{ id: entry.id, manifest: checked.value }] : []; });
  }
}
