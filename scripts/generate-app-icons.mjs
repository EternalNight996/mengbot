#!/usr/bin/env node
// MengBot app/installer icons — one source, every size.
//
// The deer shape is read from public/app-icon.svg (the single source of truth for
// the mark) and never redrawn: this script only swaps the palette to the owner's
// approved "B 紫夜" set, adds the aurora ring, and rasterises.
//
//   palette   plate #2B1B56 · deer #F7F4EC · ring #6C4CFF
//   plate     squircle rx=232 on the 1024 grid (unchanged from the official icon)
//   deer      the official <path d="..."> verbatim: no scale, no translate, no
//             extra eyes/mouth; 16/20/24px add a same-colour stroke (64/48/36 on
//             the 1024 grid = 1px/0.94px/0.84px on screen) so thin antler tines
//             do not disappear, exactly as the design draw-up specifies
//   ring      2px at a 96px icon = 21.333 units on the 1024 grid, drawn as a
//             concentric rounded rect whose outer edge lands on the plate edge
//             (inset = stroke/2, radius = 232 - stroke/2). Below 32px the ring is
//             floored at one device pixel so the silhouette still separates from a
//             black taskbar
//
// Writes: build/icon.svg + public/app-icon.svg (identical), build/icon-1024.png,
//         build/app-icons/<size>.png ladder, build/icon.iconset/* (macOS names),
//         build/icon.ico (PNG payloads 16/24/32/48/64/128/256),
//         build/icon.icns (icp4/icp5 + ic07..ic14), public PWA/runtime PNGs,
//         electron/resources/app-icon.png, then re-reads every file to self-check.
//
// Run: node scripts/generate-app-icons.mjs
//      node scripts/generate-app-icons.mjs --verify   (check the files on disk only)
//
// Rasteriser: @resvg/resvg-js (already a direct dependency of this repo) — no
// browser, no headless Chrome, no network.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

const PLATE = "#2B1B56";
const INK = "#F7F4EC";
const RING = "#6C4CFF";
const GRID = 1024;
const PLATE_RADIUS = 232;
const RING_UNITS = 64 / 3; // 2px on a 96px icon, carried onto the 1024 grid
const SMALL_STROKE = { 16: 64, 20: 48, 24: 36 };
const LADDER = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512, 1024];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

const OFFICIAL_SVG = "public/app-icon.svg";
const DEER_PREFIX = "M437,544c-17.3-17.3-32.2-36.4-51-52.5c-4";
const DEER_LENGTH = 2926;

/** The official deer path, verbatim. */
function readDeer() {
  const svg = readFileSync(OFFICIAL_SVG, "utf8");
  const match = svg.match(/<path\s+d="([^"]+)"[^>]*\/>/);
  if (!match) throw new Error("no <path d=\"...\"/> in " + OFFICIAL_SVG);
  const d = match[1];
  // Guard: a re-extraction of some other shape must not slip through silently.
  if (!d.startsWith(DEER_PREFIX) || d.length !== DEER_LENGTH) {
    throw new Error("unexpected deer path (len " + d.length + "): refusing to generate icons");
  }
  return d;
}

function ringUnitsFor(size) {
  return size <= 24 ? Math.max(RING_UNITS, GRID / size) : RING_UNITS;
}

/** The 1024 master. stroke/ring are per-size only at the rasterising step. */
function masterSvg(deer, options) {
  const stroke = options.deerStroke || 0;
  const ring = options.ringUnits;
  const inset = round(ring / 2);
  const side = round(GRID - ring);
  const radius = round(PLATE_RADIUS - inset);
  const deerStroke = stroke
    ? ' stroke="' + INK + '" stroke-width="' + round(stroke) + '" stroke-linejoin="round" stroke-linecap="round"'
    : "";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="MengBot mark">',
    '  <rect width="1024" height="1024" rx="232" fill="' + PLATE + '"/>',
    '  <path d="' + deer + '" fill="' + INK + '" fill-rule="evenodd"' + deerStroke + "/>",
    '  <rect x="' + inset + '" y="' + inset + '" width="' + side + '" height="' + side + '" rx="' + radius + '" fill="none" stroke="' + RING + '" stroke-width="' + round(ring) + '"/>',
    "</svg>",
    "",
  ].join("\n");
}

/** Trim float noise so the committed SVG stays readable. */
function round(value) {
  return Math.round(value * 10000) / 10000;
}

function rasterise(svg, size) {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
}

function pngSize(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Windows ICO: directory of PNG payloads (Vista+ reads PNG entries directly). */
function buildIco(pngs) {
  const count = pngs.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(count, 4);
  const directory = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  pngs.forEach((entry, index) => {
    const at = index * 16;
    directory[at] = entry.size >= 256 ? 0 : entry.size; // 0 means 256
    directory[at + 1] = entry.size >= 256 ? 0 : entry.size;
    directory[at + 2] = 0; // palette
    directory[at + 3] = 0; // reserved
    directory.writeUInt16LE(1, at + 4); // colour planes
    directory.writeUInt16LE(32, at + 6); // bits per pixel
    directory.writeUInt32LE(entry.png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += entry.png.length;
  });
  return Buffer.concat([header, directory, ...pngs.map(entry => entry.png)]);
}

/**
 * macOS ICNS: a container of typed PNG chunks. Types follow Apple's mapping
 * (icp4 16, icp5 32, ic07 128, ic08 256, ic09 512, ic10 512@2x, ic11 16@2x,
 * ic12 32@2x, ic13 128@2x, ic14 256@2x). A TOC listing the png types is written
 * first, the way iconutil does it; macOS ignores it but other tools read it.
 */
function buildIcns(pngs) {
  const entries = [
    ["icp4", 16], ["icp5", 32], ["ic07", 128], ["ic08", 256], ["ic09", 512],
    ["ic10", 1024], ["ic11", 32], ["ic12", 64], ["ic13", 256], ["ic14", 512],
  ];
  const chunks = entries.map(([type, size]) => {
    const png = pngs.get(size);
    if (!png) throw new Error("missing " + size + "px raster for " + type);
    const header = Buffer.alloc(8);
    header.write(type, 0, "ascii");
    header.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([header, png]);
  });
  const tocBody = Buffer.concat(chunks.map(chunk => chunk.subarray(0, 8)));
  const tocHeader = Buffer.alloc(8);
  tocHeader.write("TOC ", 0, "ascii");
  tocHeader.writeUInt32BE(8 + tocBody.length, 4);
  const body = Buffer.concat([tocHeader, tocBody, ...chunks]);
  const head = Buffer.alloc(8);
  head.write("icns", 0, "ascii");
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/** Read a PNG back and count how much of it the deer actually covers. */
function inkCoverage(buffer) {
  const source = decodePng(buffer);
  let opaque = 0;
  let cream = 0;
  for (let i = 0; i < source.data.length; i += 4) {
    if (source.data[i + 3] > 8) opaque += 1;
    if (source.data[i] > 200 && source.data[i + 1] > 190 && source.data[i + 2] > 170) cream += 1;
  }
  return { opaque, cream, total: source.width * source.height };
}

function decodePng(buffer) {
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colourType = 0;
  let interlace = 0;
  const idat = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.subarray(at + 4, at + 8).toString("ascii");
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colourType = body[9];
      interlace = body[12];
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  if (depth !== 8 || colourType !== 6 || interlace !== 0) {
    throw new Error("expected 8-bit RGBA, non-interlaced PNG");
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const out = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= 4 ? line[i - 4] : 0;
      const up = previous[i];
      const upLeft = i >= 4 ? previous[i - 4] : 0;
      if (filter === 1) line[i] = (line[i] + left) & 255;
      else if (filter === 2) line[i] = (line[i] + up) & 255;
      else if (filter === 3) line[i] = (line[i] + ((left + up) >> 1)) & 255;
      else if (filter === 4) {
        const pa = Math.abs(up - upLeft);
        const pb = Math.abs(left - upLeft);
        const pc = Math.abs(left + up - 2 * upLeft);
        const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        line[i] = (line[i] + predictor) & 255;
      }
    }
    line.copy(out, y * stride);
    previous = line;
  }
  return { width, height, data: out };
}

function main() {
  const verifyOnly = process.argv.includes("--verify");
  const deer = readDeer();
  // rasters are cached per size: the ladder, the ICO/ICNS payloads and the PWA
  // files all ask for the same rasters, and each one carries its own stroke/ring
  // tuning for the size it will be seen at.
  const rasters = new Map();
  const png = size => {
    if (!rasters.has(size)) {
      rasters.set(size, rasterise(masterSvg(deer, { deerStroke: SMALL_STROKE[size] || 0, ringUnits: ringUnitsFor(size) }), size));
    }
    return rasters.get(size);
  };
  for (const size of LADDER) png(size);
  const touch = png(180); // iOS home screen, not on the ladder
  const master = masterSvg(deer, { deerStroke: 0, ringUnits: RING_UNITS });

  const writes = new Map();
  writes.set("build/icon.svg", Buffer.from(master, "utf8"));
  writes.set("public/app-icon.svg", Buffer.from(master, "utf8"));
  writes.set("build/icon-1024.png", png(1024));
  writes.set("electron/resources/app-icon.png", png(1024));
  writes.set("public/app-icon-512.png", png(512));
  writes.set("public/app-icon-192.png", png(192));
  writes.set("public/apple-touch-icon.png", touch);
  writes.set("public/app-180.png", touch);
  for (const size of LADDER) writes.set("build/app-icons/" + size + ".png", png(size));
  // macOS iconset names (iconutil-compatible; build/icon.icns is generated from the same rasters)
  writes.set("build/icon.iconset/icon_16x16.png", png(16));
  writes.set("build/icon.iconset/icon_16x16@2x.png", png(32));
  writes.set("build/icon.iconset/icon_32x32.png", png(32));
  writes.set("build/icon.iconset/icon_32x32@2x.png", png(64));
  writes.set("build/icon.iconset/icon_64x64.png", png(64));
  writes.set("build/icon.iconset/icon_64x64@2x.png", png(128));
  writes.set("build/icon.iconset/icon_128x128.png", png(128));
  writes.set("build/icon.iconset/icon_128x128@2x.png", png(256));
  writes.set("build/icon.iconset/icon_256x256.png", png(256));
  writes.set("build/icon.iconset/icon_256x256@2x.png", png(512));
  writes.set("build/icon.iconset/icon_512x512.png", png(512));
  writes.set("build/icon.iconset/icon_512x512@2x.png", png(1024));
  writes.set("build/icon.ico", buildIco(ICO_SIZES.map(size => ({ size, png: png(size) }))));
  writes.set("build/icon.icns", buildIcns({ get: size => png(size) }));

  if (!verifyOnly) {
    for (const [path, body] of writes) {
      mkdirSync(path.slice(0, path.lastIndexOf("/")), { recursive: true });
      writeFileSync(path, body);
    }
  }

  // ---- self-check: read every file back and prove its header/dimension table
  const problems = [];
  for (const [path, expected] of writes) {
    if (!existsSync(path)) {
      problems.push("missing " + path);
      continue;
    }
    const actual = readFileSync(path);
    if (verifyOnly && !actual.equals(expected)) problems.push("stale " + path + " (differs from a fresh render)");
  }
  const svgFiles = ["build/icon.svg", "public/app-icon.svg"];
  for (const path of svgFiles) {
    const text = readFileSync(path, "utf8");
    if (!text.includes(deer)) problems.push(path + ": deer path is not the official one");
    if (!text.includes('fill="' + PLATE + '"') || !text.includes('fill="' + INK + '"') || !text.includes('stroke="' + RING + '"')) {
      problems.push(path + ": palette is not B 紫夜");
    }
  }

  console.log("== raster ladder");
  for (const size of LADDER) {
    const file = "build/app-icons/" + size + ".png";
    const buffer = readFileSync(file);
    const dims = pngSize(buffer);
    const ink = inkCoverage(buffer);
    const ok = dims.width === size && dims.height === size && ink.cream > 0 && ink.opaque > ink.cream;
    if (!ok) problems.push(file + " failed inspection");
    console.log(
      "  " + String(size).padStart(4) + "px  " + dims.width + "x" + dims.height +
      "  " + String(buffer.length).padStart(6) + "B  cream-ink " + (100 * ink.cream / ink.total).toFixed(1) + "%" +
      "  pass=" + String(ink.opaque / ink.total > 0.9)
    );
  }

  console.log("== bundled PNG targets");
  for (const path of ["build/icon-1024.png", "electron/resources/app-icon.png", "public/app-icon-512.png", "public/app-icon-192.png", "public/apple-touch-icon.png", "public/app-180.png"]) {
    const buffer = readFileSync(path);
    const dims = pngSize(buffer);
    if (dims.width !== dims.height) problems.push(path + " is not square");
    console.log("  " + path.padEnd(34) + dims.width + "x" + dims.height + "  " + buffer.length + "B");
  }

  const ico = readFileSync("build/icon.ico");
  const icoCount = ico.readUInt16LE(4);
  console.log("== build/icon.ico  reserved=" + ico.readUInt16LE(0) + " type=" + ico.readUInt16LE(2) + " count=" + icoCount);
  if (icoCount !== ICO_SIZES.length) problems.push("ico entry count " + icoCount);
  for (let index = 0; index < icoCount; index += 1) {
    const at = 6 + index * 16;
    const width = ico[at] || 256;
    const height = ico[at + 1] || 256;
    const bytes = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    const payload = ico.subarray(offset, offset + bytes);
    const dims = pngSize(payload);
    const ok = width === height && dims.width === width && dims.height === height && ICO_SIZES.includes(width);
    if (!ok) problems.push("ico entry " + index + " (" + width + ") is broken");
    console.log("  " + String(width).padStart(4) + "x" + String(height).padEnd(4) + " png=" + dims.width + "x" + dims.height + " bytes=" + String(bytes).padStart(6) + " offset=" + offset + " ok=" + ok);
  }

  const icns = readFileSync("build/icon.icns");
  const length = icns.readUInt32BE(4);
  console.log("== build/icon.icns  magic=" + icns.subarray(0, 4).toString("ascii") + " length=" + length + " file=" + icns.length);
  if (icns.subarray(0, 4).toString("ascii") !== "icns") problems.push("icns magic");
  if (length !== icns.length) problems.push("icns length field " + length + " != " + icns.length);
  let at = 8;
  const seen = [];
  while (at < icns.length) {
    const type = icns.subarray(at, at + 4).toString("ascii");
    const chunkLength = icns.readUInt32BE(at + 4);
    const body = icns.subarray(at + 8, at + chunkLength);
    if (chunkLength < 8 || at + chunkLength > icns.length) {
      problems.push("icns chunk " + type + " overruns the file");
      break;
    }
    if (type !== "TOC ") {
      const dims = pngSize(body);
      seen.push(type + "=" + dims.width);
      const expected = { icp4: 16, icp5: 32, ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 }[type];
      if (expected !== dims.width || dims.width !== dims.height) problems.push("icns " + type + " carries " + dims.width + "px, expected " + expected);
      console.log("  " + type + "  chunk=" + String(chunkLength).padStart(7) + "  png=" + dims.width + "x" + dims.height);
    } else {
      console.log("  TOC   entries=" + (chunkLength - 8) / 8);
    }
    at += chunkLength;
  }
  console.log("  types: " + seen.join(" "));

  if (problems.length) {
    console.error("== FAILED");
    for (const problem of problems) console.error("  - " + problem);
    process.exitCode = 1;
    return;
  }
  console.log("== all icon assets verified: deer path official, palette B 紫夜, ICO/ICNS tables consistent");
}

main();
