import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { BODY_DEFS } from "./builders.ts";
import { maskFromPolylines } from "./raster.ts";
import { applyFit, boundsOf, fitTransform, flatten } from "./geometry.ts";
import { fieldFromMask, sampleSdf } from "./sdf.ts";
import { buildClouds, report } from "./solve.ts";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies.ts";
import { FACE_CENTRE, MOUTH_STROKE } from "../../src/components/cursor-face-data.ts";
import { DEER_FACES, deerFaceFrame } from "../../src/components/deer-face.ts";
import { DEER_SILHOUETTE } from "../../src/components/deer-silhouette.ts";

// fileURLToPath, not `.pathname`: on Windows the latter yields "/C:/…" with a
// leading slash, which is not a usable cwd — spawnSync then fails ENOENT.
const root = fileURLToPath(new URL("../../", import.meta.url));

// Guards the TypeScript catalog the desktop and web apps use. The generator writes
// the native catalogs only when given their paths (`--swift`, `--kotlin`).
const TS_PATH = "../../shared/mascot-bodies.ts";

// Normalised to LF: a clone whose git config disagrees with .gitattributes must
// fail over generated content, not line endings.
const read = (p) =>
  readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const write = (p, contents) => writeFileSync(new URL(p, import.meta.url), contents);

/** Which lines differ, bounded so the message stays readable against ~100KB. */
function describeDrift(label, before, after) {
  if (before === after) return null;
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const max = Math.max(beforeLines.length, afterLines.length);
  const diffs = [];
  for (let i = 0; i < max && diffs.length < 8; i++) {
    if (beforeLines[i] !== afterLines[i]) {
      diffs.push(`  line ${i + 1}:\n    checked-in: ${JSON.stringify(beforeLines[i] ?? "<missing>")}\n    fresh run:  ${JSON.stringify(afterLines[i] ?? "<missing>")}`);
    }
  }
  const more = diffs.length >= 8 ? "\n  ...(more lines differ, truncated)" : "";
  return `${label} diverged from a fresh generator run at ${diffs.length}${diffs.length >= 8 ? "+" : ""} line(s):\n${diffs.join("\n")}${more}`;
}

describe("generated catalogs", () => {
  it("match a fresh run of the generator", () => {
    const before = {
      ts: read(TS_PATH),
    };

    try {
      // process.execPath, not "node": runs the same interpreter as the test and does
      // not depend on `node` being resolvable on PATH.
      execFileSync(process.execPath, ["--experimental-strip-types", "scripts/gen-mascot-bodies.ts"], {
        cwd: root,
        stdio: "pipe",
      });
    } catch (err) {
      throw new Error(
        `Running \`pnpm gen:bodies\` failed while checking the catalogs for drift. ` +
          `The working tree may now hold a partially-written or reverted file — run ` +
          `\`git status\` / \`git diff -- shared/mascot-bodies.ts\` ` +
          `before trusting either file. Original error:\n${err.stderr?.toString() ?? err.message}`
      );
    }

    const after = {
      ts: read(TS_PATH),
    };

    // The generator rewrote both tracked files: restore the checked-in bytes
    // whether or not this passes, so a failure never leaves the tree dirty.
    write(TS_PATH, before.ts);

    const drifts = [
      describeDrift("shared/mascot-bodies.ts", before.ts, after.ts),
    ].filter(Boolean);

    if (drifts.length > 0) {
      throw new Error(
        `A fresh \`pnpm gen:bodies\` run produced output that does not match the ` +
          `checked-in catalog(s). Either a catalog was hand-edited after it was ` +
          `generated, or the generator is non-deterministic — in either case, fix the ` +
          `cause, never this assertion. The working tree has been restored to the ` +
          `checked-in bytes; the divergence was:\n\n${drifts.join("\n\n")}`
      );
    }
  }, 120_000);
});

describe("every baked anchor", () => {
  /** The four extreme pointer aims the generator solves against. */
  const AIMS = [
    { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: 1, y: 1 },
  ];

  it("clears the silhouette across every expression and every gaze", () => {
    for (const id of MASCOT_BODY_IDS) {
      // The deer is hand-drawn vector art, not one solved outline; its own clip is checked below.
      const def = BODY_DEFS.find(s => s.id === id);
      if (!def) continue;
      const polylines = flatten(def.d);
      const fit = fitTransform(boundsOf(polylines));
      const sdf = fieldFromMask(maskFromPolylines(applyFit(polylines, fit), 256), 256);

      for (const aim of AIMS) {
        const result = report(buildClouds(0, undefined, aim), sdf, MASCOT_BODIES[id].anchor);
        expect(result.clipping, `${id} clips looking (${aim.x}, ${aim.y})`).toEqual([]);
      }
    }
  }, 120_000);

  it("keeps every deer expression inside the hand-drawn head clip at every gaze", () => {
    expect(MASCOT_BODIES.deer.body).toBe(DEER_SILHOUETTE.body);
    expect(MASCOT_BODIES.deer.clip).toBe(DEER_SILHOUETTE.clip);
    expect(MASCOT_BODIES.deer.anchor).toEqual(DEER_SILHOUETTE.anchor);
    const clipPath = /^<path d="([^"]+)"\/>$/.exec(DEER_SILHOUETTE.clip.trim());
    const fit = /^translate\(0 0\) scale\(([0-9.]+)\)$/.exec(DEER_SILHOUETTE.fit);
    expect(clipPath).not.toBeNull();
    expect(fit).not.toBeNull();
    const polylines = flatten(clipPath[1]);
    const sdf = fieldFromMask(maskFromPolylines(applyFit(polylines, { scale: Number(fit[1]), tx: 0, ty: 0 }), 256), 256);
    for (const aim of AIMS) {
      const result = report(buildClouds(0, undefined, aim), sdf, DEER_SILHOUETTE.anchor);
      expect(result.clipping, `deer clips looking (${aim.x}, ${aim.y})`).toEqual([]);
    }
  }, 120_000);

  it("keeps the designed deer eye ink, soft lids and stroked mouths inside the hand-drawn head clip", () => {
    const clipPath = /^<path d="([^"]+)"\/>$/.exec(DEER_SILHOUETTE.clip.trim());
    const fit = /^translate\(0 0\) scale\(([0-9.]+)\)$/.exec(DEER_SILHOUETTE.fit);
    const sdf = fieldFromMask(maskFromPolylines(applyFit(flatten(clipPath[1]), { scale: Number(fit[1]), tx: 0, ty: 0 }), 256), 256);
    const anchor = DEER_SILHOUETTE.anchor;
    const toView = (x, y) => [anchor.x + (x - FACE_CENTRE[0]) * anchor.scale, anchor.y + (y - FACE_CENTRE[1]) * anchor.scale];
    const PAD = 2;
    let tightest = Infinity;
    DEER_FACES.forEach((_, index) => {
      const frame = deerFaceFrame(index, index, 1);
      frame.rings.forEach((ring, eye) => {
        expect(ring, `face ${index} eye ${eye}`).toHaveLength(48);
        for (const [x, y] of ring) {
          const margin = sampleSdf(sdf, ...toView(x, y));
          tightest = Math.min(tightest, margin);
          expect(margin, `face ${index} eye ${eye} at (${x.toFixed(1)}, ${y.toFixed(1)})`).toBeGreaterThanOrEqual(PAD);
        }
      });
      const mouth = frame.mouth;
      const radians = (mouth.angle * Math.PI) / 180;
      const strokeReach = (MOUTH_STROKE / 2) * anchor.scale;
      for (let step = 0; step <= 20; step++) {
        const t = step / 20;
        const lx = (1 - t) * (1 - t) * -mouth.halfWidth + t * t * mouth.halfWidth;
        const ly = 2 * (1 - t) * t * mouth.bow;
        const x = mouth.x + lx * Math.cos(radians) - ly * Math.sin(radians);
        const y = mouth.y + lx * Math.sin(radians) + ly * Math.cos(radians);
        const margin = sampleSdf(sdf, ...toView(x, y)) - strokeReach;
        tightest = Math.min(tightest, margin);
        expect(margin, `face ${index} mouth step ${step}`).toBeGreaterThanOrEqual(PAD);
      }
    });
    // The old cursor shapes only cleared the clip by ~1 unit; the fawn's own rounded ink sits comfortably inside.
    expect(tightest).toBeGreaterThan(20);
  }, 120_000);
});
