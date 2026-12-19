#!/usr/bin/env node
/**
 * MengBot README visual asset generator.
 *
 * Inputs:  public/app-icon.svg (the canonical purple/ivory deer mark, inlined unchanged)
 * Outputs: assets/readme/{hero-zh,hero-en,social-preview,architecture,workflow}.{svg,png}
 *          plus assets/readme/social-preview.jpg (high-quality JPEG companion for GitHub/OG upload).
 *
 * Run from the repository root:  node assets/readme/tools/render-readme-assets.mjs
 * Renderer: @resvg/resvg-js (direct dependency). PNG/JPEG encoding: sharp (existing pnpm store).
 * Tested on Windows with Microsoft YaHei, Segoe UI and Cascadia/Consolas installed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'assets/readme');
const require = createRequire(import.meta.url);
const { Resvg } = require(path.join(ROOT, 'node_modules/@resvg/resvg-js/index.js'));
let sharp;
for (const candidate of [path.join(ROOT, 'node_modules/.pnpm/node_modules/sharp'), 'sharp']) {
  try { sharp = require(candidate); break; } catch (e) { /* try the next resolution path */ }
}
if (!sharp) throw new Error('sharp is required for final PNG/JPEG encoding (expected in the existing pnpm install).');

const C = {
  ink: '#080611', ink2: '#0D0920', night: '#110B25', deep: '#2B1B56',
  violet: '#6C4CFF', lavender: '#B9A6FF', lilac: '#A99BFF', sky: '#8FD3FF',
  mint: '#5EEAD4', amber: '#FFB86B', rose: '#FF9EC4', pink: '#F9A8D4',
  white: '#FAF8FF', text: '#F4F1FB', soft: '#C9C0DF', muted: '#9A90B5'
};
const FONT = {
  zh: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans CJK SC', 'Segoe UI', sans-serif",
  en: "'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif",
  mono: "'Cascadia Mono', Consolas, 'SFMono-Regular', monospace"
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f = (n) => Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();

function text(x, y, str, o = {}) {
  const { size = 16, fill = C.white, weight = 400, font = FONT.en, anchor = 'start', ls = 0, opacity = 1 } = o;
  return '<text x="' + f(x) + '" y="' + f(y) + '" font-family="' + font + '" font-size="' + f(size) + '" font-weight="' + weight + '" fill="' + fill + '"' +
    (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') +
    (ls !== 0 ? ' letter-spacing="' + f(ls) + '"' : '') +
    (opacity !== 1 ? ' opacity="' + opacity + '"' : '') + '>' + esc(str) + '</text>';
}

function svgDoc(w, h, defs, body, title, desc) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-labelledby="mb-title mb-desc">\n' +
    '  <title id="mb-title">' + esc(title) + '</title>\n' +
    '  <desc id="mb-desc">' + esc(desc) + '</desc>\n' +
    '  <defs>\n' + defs + '\n  </defs>\n' + body + '\n</svg>\n';
}

// ---------- Real brand artwork (read from the repository, never redrawn) ----------
const appIconInner = fs.readFileSync(path.join(ROOT, 'public/app-icon.svg'), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

function appIcon(x, y, size) {
  return '<svg x="' + f(x) + '" y="' + f(y) + '" width="' + f(size) + '" height="' + f(size) + '" viewBox="0 0 1024 1024" overflow="hidden">' + appIconInner + '</svg>';
}

// ---------- Hand-drawn line icon set (24px grid, consistent round caps) ----------
const GLYPHS = {
  shieldCheck: '<path d="M12 3.2 19 6.2v4.9c0 4.3-2.8 8.2-7 9.7-4.2-1.5-7-5.4-7-9.7V6.2l7-3Z"/><path d="m8.7 11.8 2.2 2.2 4.4-4.6"/>',
  sliders: '<path d="M4 7h9.2M18 7h2M4 17h1.8M10.4 17H20M4 12h4.2M12.8 12H20"/><circle cx="15.6" cy="7" r="2.1"/><circle cx="8.1" cy="17" r="2.1"/><circle cx="10.5" cy="12" r="2.1"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12.4" rx="2.4"/><path d="M8.2 20h7.6M12 16.9V20"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.2 20c.3-3.2 2.6-5.3 5.8-5.3s5.5 2.1 5.8 5.3"/><path d="M15.5 5.3a3.1 3.1 0 0 1 0 5.9M17.2 15.1c2.1.5 3.5 2.3 3.7 4.9"/>',
  crown: '<path d="M3.5 18.3 2.4 7.4l5.4 4.2L12 4.4l4.2 7.2 5.4-4.2-1.1 10.9H3.5Z"/><path d="M4 21h16"/>',
  code: '<path d="m8.2 7-5 5 5 5M15.8 7l5 5-5 5M13.6 4.8l-3.2 14.4"/>',
  trending: '<path d="M3.5 19.5h17M4.5 15.5l4.7-4.7 3.2 2.8 6-6.6"/><path d="M14.7 6.5h4.2v4.2"/>',
  headset: '<path d="M4.2 13.8v-2a7.8 7.8 0 0 1 15.6 0v2"/><rect x="3.2" y="12.6" width="4.1" height="6.6" rx="2"/><rect x="16.7" y="12.6" width="4.1" height="6.6" rx="2"/><path d="M19 19.1c0 1.6-1.8 2.4-4.2 2.4"/>',
  research: '<circle cx="10.4" cy="10.4" r="5.6"/><path d="m14.6 14.6 5.4 5.4M10.4 8v4.8M8 10.4h4.8"/>',
  layers: '<path d="m12 3 8.8 4.5L12 12 3.2 7.5 12 3Z"/><path d="m3.2 12 8.8 4.5 8.8-4.5M3.2 16.5 12 21l8.8-4.5"/>',
  server: '<rect x="3.5" y="4" width="17" height="7" rx="2.2"/><rect x="3.5" y="13" width="17" height="7" rx="2.2"/><path d="M7.5 7.5h.01M7.5 16.5h.01M12 7.5h4.5M12 16.5h4.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.7 4 6 4 9s-1.3 6.3-4 9c-2.7-2.7-4-6-4-9s1.3-6.3 4-9Z"/>',
  smartphone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M10.8 18.3h2.4"/>',
  browser: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M3 9h18M6.2 6.8h.01M8.6 6.8h.01M11 6.8h.01"/>',
  robot: '<rect x="4.5" y="8" width="15" height="11.5" rx="3.4"/><path d="M12 4v4M9 12.4v1.2M15 12.4v1.2M9.2 16.4h5.6"/><circle cx="12" cy="3.5" r="1"/>',
  chat: '<path d="M6.2 5h11.6a3 3 0 0 1 3 3v5.8a3 3 0 0 1-3 3h-6.2L7 20.2v-3.4h-.8a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z"/><circle cx="8.6" cy="11.2" r=".85" fill="{{c}}" stroke="none"/><circle cx="12" cy="11.2" r=".85" fill="{{c}}" stroke="none"/><circle cx="15.4" cy="11.2" r=".85" fill="{{c}}" stroke="none"/>',
  calendarCheck: '<rect x="3.5" y="5.2" width="17" height="15.3" rx="3"/><path d="M8 3.2v4M16 3.2v4M3.5 10h17M8.2 15.2l2.5 2.5 4.5-5"/>',
  folderSpark: '<path d="M3.2 7.3A2.3 2.3 0 0 1 5.5 5h4l2.1 2.2h6.9a2.3 2.3 0 0 1 2.3 2.3v7.2a2.3 2.3 0 0 1-2.3 2.3h-13a2.3 2.3 0 0 1-2.3-2.3V7.3Z"/><path d="m12 10.7 1.05 2.25 2.35 1.05-2.35 1.05L12 17.4l-1.05-2.35L8.6 14l2.35-1.05L12 10.7Z"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="m7 9.2 3.2 2.8L7 14.8M12.8 15.2h4.3"/>',
  link: '<path d="M10.2 13.8a4.1 4.1 0 0 0 5.8 0l2.9-2.9a4.1 4.1 0 0 0-5.8-5.8l-1.5 1.5"/><path d="M13.8 10.2a4.1 4.1 0 0 0-5.8 0l-2.9 2.9a4.1 4.1 0 0 0 5.8 5.8l1.5-1.5"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.9"/><path d="M4.5 5.5v6.3c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9V5.5"/><path d="M4.5 11.8v6.3c0 1.6 3.4 2.9 7.5 2.9s7.5-1.3 7.5-2.9v-6.3"/>',
  folder: '<path d="M3.2 7.3A2.3 2.3 0 0 1 5.5 5h4l2.1 2.2h6.9a2.3 2.3 0 0 1 2.3 2.3v7.2a2.3 2.3 0 0 1-2.3 2.3h-13a2.3 2.3 0 0 1-2.3-2.3V7.3Z"/>',
  paperclip: '<path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.4-8.4a3.4 3.4 0 0 1 4.8 4.8l-8.4 8.4a1.8 1.8 0 0 1-2.5-2.5l7.6-7.6"/>',
  bars: '<path d="M6 20V11M12 20V4M18 20v-6.5" stroke-width="2.4"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 0 1-.8-9.93A6.5 6.5 0 0 1 18.9 9.6 4.8 4.8 0 0 1 17.5 19Z"/>',
  key: '<circle cx="8" cy="15" r="4.2"/><path d="m11.1 11.9 8.2-8.2M16.4 6.7l3 3M14 9.1l2 2"/>',
  shieldLock: '<path d="M12 3.2 19 6.2v4.9c0 4.3-2.8 8.2-7 9.7-4.2-1.5-7-5.4-7-9.7V6.2l7-3Z"/><rect x="9" y="10.8" width="6" height="5.4" rx="1.4"/><path d="M10.3 10.8V9.5a1.7 1.7 0 0 1 3.4 0v1.3"/>',
  userCheck: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.3-3.2 2.6-5.3 5.8-5.3 1.3 0 2.5.3 3.5.9"/><path d="m15 17 2.1 2.1 4.1-4.4"/>',
  tree: '<rect x="3" y="3.5" width="6" height="5" rx="1.5"/><rect x="15" y="4" width="6" height="5" rx="1.5"/><rect x="15" y="14.5" width="6" height="5" rx="1.5"/><path d="M6 8.5V17h9M6 12h9v4.5"/>',
  package: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.3 7.6 7.7 4.4 7.7-4.4M12 12v9M8.2 5.2l8 4.6"/>'
};

function icon(name, x, y, size, color, stroke = 1.8) {
  const raw = GLYPHS[name];
  if (!raw) throw new Error('Unknown icon: ' + name);
  return '<g transform="translate(' + f(x) + ' ' + f(y) + ') scale(' + (size / 24).toFixed(4) + ')" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-linejoin="round">' + raw.replace(/\{\{c\}\}/g, color) + '</g>';
}

// ---------- Original orbit artwork: five role nodes circle the purple deer mark as the team nucleus ----------
const ROLES = [
  { key: 'commander', zh: '指挥官', en: 'COMMANDER', color: C.amber, light: '#FFD9A3', base: '#FFB86B', dark: '#E9933E', glyph: 'crown', angle: -90, w: 152 },
  { key: 'engineer', zh: '工程师', en: 'ENGINEER', color: C.lilac, light: '#D4CAFF', base: '#A99BFF', dark: '#7965F2', glyph: 'code', angle: -18, w: 148 },
  { key: 'operations', zh: '运营', en: 'OPERATIONS', color: C.rose, light: '#FFC7DE', base: '#FF9EC4', dark: '#F06CA7', glyph: 'trending', angle: 54, w: 138 },
  { key: 'support', zh: '客服', en: 'SUPPORT', color: C.mint, light: '#A9F8EB', base: '#5EEAD4', dark: '#2AC7B2', glyph: 'headset', angle: 126, w: 138 },
  { key: 'research', zh: '研究', en: 'RESEARCH', color: C.sky, light: '#BFE8FF', base: '#8FD3FF', dark: '#55B4EF', glyph: 'research', angle: 198, w: 138 }
];
const rad = (deg) => deg * Math.PI / 180;
function cubicAt(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return { x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x, y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y };
}

function orbitArt(o) {
  const { cx, cy, rx, ry, hubR, compact = false } = o;
  let defs = '', body = '';
  const haloR = compact ? 222 : 196;
  defs += '<radialGradient id="orbitHalo"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".54"/><stop offset=".42" stop-color="#6C4CFF" stop-opacity=".22"/><stop offset=".76" stop-color="#6C4CFF" stop-opacity=".07"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="orbitMint"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".22"/><stop offset=".6" stop-color="#5EEAD4" stop-opacity=".06"/><stop offset="1" stop-color="#5EEAD4" stop-opacity="0"/></radialGradient>';
  defs += '<linearGradient id="ringSpectrum" x1="' + f(cx - hubR) + '" y1="' + f(cy - hubR) + '" x2="' + f(cx + hubR) + '" y2="' + f(cy + hubR) + '" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#E4D7FF"/><stop offset=".28" stop-color="#9B8BFF"/><stop offset=".52" stop-color="#5EEAD4"/><stop offset=".76" stop-color="#FFD08F"/><stop offset="1" stop-color="#FF9EC4"/></linearGradient>';
  defs += '<radialGradient id="coreDisc" cx="36%" cy="28%" r="88%"><stop offset="0" stop-color="#6248E8"/><stop offset=".42" stop-color="#39238B"/><stop offset=".8" stop-color="#21134F"/><stop offset="1" stop-color="#140C30"/></radialGradient>';
  defs += '<filter id="nodeShadow" x="-35%" y="-45%" width="170%" height="210%"><feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#03010A" flood-opacity=".52"/></filter>';

  body += '<circle cx="' + f(cx - (compact ? 124 : 128)) + '" cy="' + f(cy + (compact ? 108 : 118)) + '" r="' + f(haloR * 0.9) + '" fill="url(#orbitMint)"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(haloR) + '" fill="url(#orbitHalo)"/>';

  // Decorative orbit astronomy, kept very quiet behind the team.
  if (!compact) {
    body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="150" fill="none" stroke="#D7CDFF" stroke-opacity=".10" stroke-width="1"/>';
    body += '<path d="M ' + f(cx + 130) + ' ' + f(cy - 126) + ' A 181 181 0 0 1 ' + f(cx + 176) + ' ' + f(cy + 43) + '" fill="none" stroke="url(#ringSpectrum)" stroke-width="2" stroke-linecap="round" opacity=".46"/>';
    body += '<path d="M ' + f(cx - 168) + ' ' + f(cy + 68) + ' A 181 181 0 0 1 ' + f(cx - 119) + ' ' + f(cy - 136) + '" fill="none" stroke="url(#ringSpectrum)" stroke-width="2" stroke-linecap="round" opacity=".28"/>';
    body += '<ellipse cx="' + f(cx) + '" cy="' + f(cy) + '" rx="' + f(rx) + '" ry="' + f(ry) + '" fill="none" stroke="#D7CDFF" stroke-opacity=".24" stroke-width="1.25" stroke-dasharray="1 9" stroke-linecap="round"/>';
  } else {
    body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(rx) + '" fill="none" stroke="#E8DFFF" stroke-opacity=".24" stroke-width="1.4" stroke-dasharray="1.2 10" stroke-linecap="round"/>';
    body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR + 26) + '" fill="none" stroke="#E8DFFF" stroke-opacity=".10" stroke-width="1.1"/>';
    body += '<path d="M ' + f(cx + rx * 0.74) + ' ' + f(cy - rx * 0.92) + ' A 192 192 0 0 1 ' + f(cx + 190) + ' ' + f(cy + 28) + '" fill="none" stroke="url(#ringSpectrum)" stroke-width="2.3" stroke-linecap="round" opacity=".55"/>';
    body += '<path d="M ' + f(cx - 187) + ' ' + f(cy + 42) + ' A 192 192 0 0 1 ' + f(cx - 117) + ' ' + f(cy - 151) + '" fill="none" stroke="url(#ringSpectrum)" stroke-width="2.3" stroke-linecap="round" opacity=".34"/>';
  }

  let nodes = '';
  ROLES.forEach((r, i) => {
    const P = { x: cx + rx * Math.cos(rad(r.angle)), y: cy + ry * Math.sin(rad(r.angle)) };
    const len = Math.hypot(P.x - cx, P.y - cy);
    const ux = (P.x - cx) / len, uy = (P.y - cy) / len;
    const tx = -uy, ty = ux;
    const pull = compact ? 58 : 76;
    const curl = compact ? 32 : 40;
    const P1 = { x: P.x - ux * pull + tx * curl, y: P.y - uy * pull + ty * curl };
    const turn = rad(compact ? 20 : 20);
    const u3x = ux * Math.cos(turn) - uy * Math.sin(turn);
    const u3y = ux * Math.sin(turn) + uy * Math.cos(turn);
    const rEnd = hubR + 4;
    const P3 = { x: cx + u3x * rEnd, y: cy + u3y * rEnd };
    const back = compact ? 38 : 48;
    const P2 = { x: P3.x + u3x * back, y: P3.y + u3y * back };
    defs += '<linearGradient id="stream-' + r.key + '" gradientUnits="userSpaceOnUse" x1="' + f(P.x) + '" y1="' + f(P.y) + '" x2="' + f(P3.x) + '" y2="' + f(P3.y) + '"><stop offset="0" stop-color="' + r.light + '" stop-opacity=".86"/><stop offset=".42" stop-color="' + r.base + '" stop-opacity=".54"/><stop offset="1" stop-color="' + r.base + '" stop-opacity=".05"/></linearGradient>';
    defs += '<linearGradient id="avatar-' + r.key + '" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="' + r.light + '"/><stop offset=".48" stop-color="' + r.base + '"/><stop offset="1" stop-color="' + r.dark + '"/></linearGradient>';
    body += '<path d="M ' + f(P.x) + ' ' + f(P.y) + ' C ' + f(P1.x) + ' ' + f(P1.y) + ' ' + f(P2.x) + ' ' + f(P2.y) + ' ' + f(P3.x) + ' ' + f(P3.y) + '" fill="none" stroke="url(#stream-' + r.key + ')" stroke-width="' + (compact ? 2.1 : 1.8) + '" stroke-linecap="round"/>';
    const pulse = cubicAt(P, P1, P2, P3, compact ? [0.50, 0.46, 0.53, 0.47, 0.51][i] : [0.52, 0.48, 0.55, 0.5, 0.46][i]);
    body += '<circle cx="' + f(pulse.x) + '" cy="' + f(pulse.y) + '" r="' + (compact ? 6 : 4.4) + '" fill="' + r.base + '" opacity=".16"/><circle cx="' + f(pulse.x) + '" cy="' + f(pulse.y) + '" r="' + (compact ? 2.6 : 2) + '" fill="' + r.light + '"/>';

    if (!compact) {
      const h = 56, top = P.y - h / 2, left = P.x - r.w / 2;
      const ax = left + 29, ay = P.y;
      nodes += '<g filter="url(#nodeShadow)">';
      nodes += '<rect x="' + f(left) + '" y="' + f(top) + '" width="' + r.w + '" height="' + h + '" rx="' + (h / 2) + '" fill="#100B22"/>';
      nodes += '<rect x="' + f(left) + '" y="' + f(top) + '" width="' + r.w + '" height="' + h + '" rx="' + (h / 2) + '" fill="' + r.base + '" opacity=".075"/>';
      nodes += '<rect x="' + f(left + 0.6) + '" y="' + f(top + 0.6) + '" width="' + f(r.w - 1.2) + '" height="' + f(h - 1.2) + '" rx="' + ((h - 1.2) / 2) + '" fill="none" stroke="' + r.base + '" stroke-opacity=".50" stroke-width="1.2"/>';
      nodes += '<circle cx="' + f(ax) + '" cy="' + f(ay) + '" r="22" fill="' + r.base + '" opacity=".15"/>';
      nodes += '<circle cx="' + f(ax) + '" cy="' + f(ay) + '" r="18" fill="url(#avatar-' + r.key + ')"/>';
      nodes += icon(r.glyph, ax - 10, ay - 10, 20, '#1A1130', 2.05);
      nodes += text(left + 56, P.y, r.zh, { font: FONT.zh, size: 18, weight: 700, fill: C.white });
      nodes += text(left + 56, P.y + 13.6, r.en, { size: 9.2, weight: 600, fill: r.light, ls: 1.35, opacity: 0.92 });
      nodes += '</g>';
    } else {
      const R = 26;
      nodes += '<g>';
      nodes += '<circle cx="' + f(P.x) + '" cy="' + f(P.y) + '" r="' + (R + 12) + '" fill="' + r.base + '" opacity=".07"/><circle cx="' + f(P.x) + '" cy="' + f(P.y) + '" r="' + (R + 5) + '" fill="' + r.base + '" opacity=".14"/>';
      nodes += '<circle cx="' + f(P.x) + '" cy="' + f(P.y) + '" r="' + R + '" fill="url(#avatar-' + r.key + ')" filter="url(#nodeShadow)"/>';
      nodes += '<circle cx="' + f(P.x) + '" cy="' + f(P.y) + '" r="' + f(R + 0.8) + '" fill="none" stroke="#FFFFFF" stroke-opacity=".32" stroke-width="1"/>';
      nodes += icon(r.glyph, P.x - 12.5, P.y - 12.5, 25, '#1A1130', 2.05);
      nodes += '</g>';
    }
  });
  body += nodes;

  // Hub: an aurora-lit glass nucleus carrying the real purple/ivory deer app mark. No mascot is redrawn.
  const iconSize = compact ? 188 : 168;
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR + 26) + '" fill="url(#orbitHalo)" opacity=".95"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR) + '" fill="#5B3FE8" opacity=".22"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR + 15) + '" fill="none" stroke="#E5D8FF" stroke-opacity=".15" stroke-width="1.2"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR + 6) + '" fill="none" stroke="url(#ringSpectrum)" stroke-opacity=".46" stroke-width="' + (compact ? 2.2 : 1.7) + '"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR) + '" fill="url(#coreDisc)" stroke="url(#ringSpectrum)" stroke-width="' + (compact ? 3.1 : 2.7) + '"/>';
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR - 5.5) + '" fill="none" stroke="#FFFFFF" stroke-opacity=".11" stroke-width="1"/>';
  // Tiny orbit ticks suggest a live orchestration core without adding another mascot or invented symbol.
  for (let t = 0; t < 12; t++) {
    const ang = rad(t * 30 + 15);
    const rr1 = hubR - 12, rr2 = hubR - 7.5;
    const op = (t % 3 === 0) ? '.38' : '.17';
    body += '<path d="M ' + f(cx + rr1 * Math.cos(ang)) + ' ' + f(cy + rr1 * Math.sin(ang)) + ' L ' + f(cx + rr2 * Math.cos(ang)) + ' ' + f(cy + rr2 * Math.sin(ang)) + '" stroke="#E8DEFF" stroke-opacity="' + op + '" stroke-width="1.4" stroke-linecap="round"/>';
  }
  body += '<ellipse cx="' + f(cx - (compact ? 16 : 14)) + '" cy="' + f(cy - (compact ? 18 : 16)) + '" rx="' + f(iconSize * 0.33) + '" ry="' + f(iconSize * 0.075) + '" fill="#FFFFFF" opacity=".10" transform="rotate(-26 ' + f(cx - (compact ? 16 : 14)) + ' ' + f(cy - (compact ? 18 : 16)) + ')"/>';
  body += appIcon(cx - iconSize / 2, cy - iconSize / 2, iconSize);
  body += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(hubR) + '" fill="none" stroke="url(#ringSpectrum)" stroke-width="' + (compact ? 3.1 : 2.7) + '"/>';
  // A soft baked highlight across the upper rim of the glass lens.
  body += '<path d="M ' + f(cx - hubR * 0.72) + ' ' + f(cy - hubR * 0.69) + ' A ' + f(hubR) + ' ' + f(hubR) + ' 0 0 1 ' + f(cx + hubR * 0.36) + ' ' + f(cy - hubR * 0.932) + '" fill="none" stroke="#FFFFFF" stroke-opacity=".30" stroke-width="1.35" stroke-linecap="round"/>';
  return { defs, body };
}
// ---------- Shared campaign atmosphere for hero / social ----------
function spark(x, y, size, color, opacity) {
  const s = size;
  return '<path d="M ' + f(x) + ' ' + f(y - s) + ' Q ' + f(x) + ' ' + f(y) + ' ' + f(x + s) + ' ' + f(y) + ' Q ' + f(x) + ' ' + f(y) + ' ' + f(x) + ' ' + f(y + s) + ' Q ' + f(x) + ' ' + f(y) + ' ' + f(x - s) + ' ' + f(y) + ' Q ' + f(x) + ' ' + f(y) + ' ' + f(x) + ' ' + f(y - s) + ' Z" fill="' + color + '" opacity="' + opacity + '"/>';
}

function backdrop(o) {
  const { w, h, ox, oy, fadeStart, fadeEnd, frameInset = 14, stars = [], sparks = [] } = o;
  let defs = '', body = '';
  defs += '<linearGradient id="bgBase" x1="0" y1="0" x2="' + w + '" y2="' + h + '" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0A0615"/><stop offset=".48" stop-color="#0A0718"/><stop offset="1" stop-color="#0D0821"/></linearGradient>';
  defs += '<radialGradient id="hazeTopLeft" cx="170" cy="-60" r="560" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".18"/><stop offset=".55" stop-color="#6C4CFF" stop-opacity=".05"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="hazeViolet" cx="' + ox + '" cy="' + oy + '" r="480" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".36"/><stop offset=".34" stop-color="#5538E0" stop-opacity=".23"/><stop offset=".66" stop-color="#352168" stop-opacity=".10"/><stop offset="1" stop-color="#2B1B56" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="hazeMint" cx="' + (ox + 178) + '" cy="' + (oy + 182) + '" r="280" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".17"/><stop offset=".58" stop-color="#5EEAD4" stop-opacity=".055"/><stop offset="1" stop-color="#5EEAD4" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="hazeAmber" cx="' + (ox + 205) + '" cy="' + (oy - 185) + '" r="270" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFB86B" stop-opacity=".115"/><stop offset=".6" stop-color="#FFB86B" stop-opacity=".035"/><stop offset="1" stop-color="#FFB86B" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="hazeRose" cx="' + (ox - 212) + '" cy="' + (oy + 190) + '" r="270" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF9EC4" stop-opacity=".10"/><stop offset=".6" stop-color="#FF9EC4" stop-opacity=".03"/><stop offset="1" stop-color="#FF9EC4" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="hazeSky" cx="' + (ox - 188) + '" cy="' + (oy - 165) + '" r="250" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#8FD3FF" stop-opacity=".095"/><stop offset=".6" stop-color="#8FD3FF" stop-opacity=".025"/><stop offset="1" stop-color="#8FD3FF" stop-opacity="0"/></radialGradient>';
  defs += '<pattern id="fineDots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.05" fill="#D9CCFF"/></pattern>';
  defs += '<linearGradient id="dotsFade" x1="' + fadeStart + '" y1="0" x2="' + fadeEnd + '" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#FFFFFF"/></linearGradient>';
  defs += '<mask id="dotsMask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + w + '" height="' + h + '"><rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#dotsFade)"/></mask>';
  defs += '<linearGradient id="frameStroke" x1="' + frameInset + '" y1="' + frameInset + '" x2="' + (w - frameInset) + '" y2="' + (h - frameInset) + '" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".26"/><stop offset=".32" stop-color="#C7B8FF" stop-opacity=".13"/><stop offset=".68" stop-color="#FFFFFF" stop-opacity=".07"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".04"/></linearGradient>';

  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#bgBase)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeTopLeft)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeSky)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeViolet)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeAmber)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeRose)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#hazeMint)"/>';
  body += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="url(#fineDots)" opacity=".5" mask="url(#dotsMask)"/>';
  // Very sparse stars keep the right-hand cosmos alive without turning it into confetti.
  stars.forEach((s) => { body += '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + s[2] + '" fill="' + s[3] + '" opacity="' + s[4] + '"/>'; });
  sparks.forEach((s) => { body += spark(s[0], s[1], s[2], s[3], s[4]); });
  body += '<rect x="' + (frameInset + 0.5) + '" y="' + (frameInset + 0.5) + '" width="' + (w - frameInset * 2 - 1) + '" height="' + (h - frameInset * 2 - 1) + '" rx="34" fill="none" stroke="url(#frameStroke)" stroke-width="1"/>';
  return { defs, body };
}

function brandLockup(x, y, iconSize, fontSize, pill, wordAdvance = 144) {
  let s = appIcon(x, y, iconSize);
  const baseline = y + iconSize * 0.715;
  s += text(x + iconSize + 15, baseline, 'MengBot', { size: fontSize, weight: 700, fill: C.white, ls: -0.35 });
  if (pill) {
    const px = x + iconSize + 15 + wordAdvance + 16, py = y + iconSize * 0.5 - 13.5;
    const pw = 127;
    s += '<rect x="' + f(px) + '" y="' + f(py) + '" width="' + pw + '" height="27" rx="13.5" fill="#5EEAD4" fill-opacity=".075" stroke="#5EEAD4" stroke-opacity=".26" stroke-width="1"/>';
    s += '<circle cx="' + f(px + 15) + '" cy="' + f(py + 13.5) + '" r="2.4" fill="#5EEAD4"/>';
    s += text(px + 23, py + 17.2, 'OPEN SOURCE', { size: 10.2, weight: 700, fill: '#9AF1E2', ls: 1.45 });
  }
  return s;
}

function featurePills(x, y, lang) {
  const items = lang === 'zh'
    ? [
        { label: '本地优先', w: 151, color: '#5EEAD4', icon: 'shieldCheck' },
        { label: '多模型自配', w: 170, color: '#B9A6FF', icon: 'sliders' },
        { label: '桌面+自托管', w: 186, color: '#FFB86B', icon: 'monitor' }
      ]
    : [
        { label: 'Local-first', w: 163, color: '#5EEAD4', icon: 'shieldCheck' },
        { label: 'Bring your own models', w: 281, color: '#B9A6FF', icon: 'sliders' },
        { label: 'Desktop + self-hosted', w: 270, color: '#FFB86B', icon: 'monitor' }
      ];
  let s = '', cx = x;
  items.forEach((it) => {
    s += '<g>';
    s += '<rect x="' + cx + '" y="' + y + '" width="' + it.w + '" height="52" rx="26" fill="' + it.color + '" fill-opacity=".075" stroke="' + it.color + '" stroke-opacity=".31" stroke-width="1.15"/>';
    s += '<rect x="' + (cx + 1.1) + '" y="' + (y + 1.1) + '" width="' + (it.w - 2.2) + '" height="49.8" rx="24.9" fill="none" stroke="#FFFFFF" stroke-opacity=".055" stroke-width=".8"/>';
    s += '<circle cx="' + (cx + 27) + '" cy="' + (y + 26) + '" r="15.5" fill="' + it.color + '" fill-opacity=".15"/>';
    s += icon(it.icon, cx + 18.2, y + 17.2, 17.6, it.color, 1.95);
    s += text(cx + 51 + 0.6, y + 32.5, it.label, { font: lang === 'zh' ? FONT.zh : FONT.en, size: lang === 'zh' ? 19 : 19.2, weight: lang === 'zh' ? 700 : 600, fill: '#F7F4FF' });
    s += '</g>';
    cx += it.w + 14;
  });
  return s;
}

function buildHero(lang) {
  const zh = lang === 'zh';
  const W = 1600, H = 560;
  const orbit = orbitArt({ cx: 1230, cy: 292, rx: 232, ry: 178, hubR: 122, compact: false });
  const bg = backdrop({
    w: W, h: H, ox: 1230, oy: 292, fadeStart: 850, fadeEnd: 1450,
    stars: [[1536, 78, 1.5, '#A9F8EB', .78], [1552, 133, 1.1, '#D4CAFF', .50], [938, 108, 1.4, '#FFD9A3', .58], [1548, 466, 1.5, '#8FD3FF', .55], [962, 494, 1.15, '#FFC7DE', .50], [1487, 521, 1.15, '#D4CAFF', .42], [1324, 69, 1.1, '#FFFFFF', .38], [1450, 489, 1.1, '#FFFFFF', .35]],
    sparks: [[1538, 97, 5.2, '#DCD1FF', .78], [947, 133, 3.6, '#FFD9A3', .62], [1511, 496, 3.2, '#A9F8EB', .52]]
  });
  let defs = bg.defs + orbit.defs;
  defs += '<linearGradient id="titleAurora" x1="404" y1="300" x2="808" y2="325" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#E2D4FF"/><stop offset=".28" stop-color="#B9A6FF"/><stop offset=".62" stop-color="#86D9F4"/><stop offset="1" stop-color="#5EEAD4"/></linearGradient>';
  defs += '<linearGradient id="titleAuroraEn" x1="232" y1="190" x2="620" y2="240" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#E2D4FF"/><stop offset=".3" stop-color="#B9A6FF"/><stop offset=".64" stop-color="#86D9F4"/><stop offset="1" stop-color="#5EEAD4"/></linearGradient>';
  let body = bg.body + orbit.body;
  body += brandLockup(88, 48, 48, 31, true);
  if (zh) {
    body += '<text x="88" y="228" font-family="' + FONT.zh + '" font-size="80" font-weight="700" fill="#FAF8FF">一个人干不完的活，</text>';
    body += '<text x="88" y="326" font-family="' + FONT.zh + '" font-size="80" font-weight="700" fill="#FAF8FF">交给一支</text>';
    body += '<text x="408" y="326" font-family="' + FONT.zh + '" font-size="80" font-weight="700" fill="url(#titleAurora)">机器人团队</text>';
    body += '<text x="808" y="326" font-family="' + FONT.zh + '" font-size="80" font-weight="700" fill="#FAF8FF">。</text>';
    body += '<text x="89" y="392" font-family="' + FONT.en + '" font-size="23" font-weight="600" fill="#D2CAE5" letter-spacing=".1"><tspan fill="#FAF8FF" font-weight="700">MengBot</tspan> · Open-source AI agent workforce</text>';
    body += featurePills(88, 438, 'zh');
  } else {
    body += '<text x="88" y="228" font-family="' + FONT.en + '" font-size="86" font-weight="700" fill="#FAF8FF" letter-spacing="-2.6">Your <tspan fill="url(#titleAuroraEn)">AI team.</tspan></text>';
    body += '<text x="88" y="322" font-family="' + FONT.en + '" font-size="86" font-weight="700" fill="#FAF8FF" letter-spacing="-2.6">Not another chat box.</text>';
    body += '<text x="89" y="390" font-family="' + FONT.en + '" font-size="23" font-weight="600" fill="#D2CAE5" letter-spacing=".1"><tspan fill="#FAF8FF" font-weight="700">MengBot</tspan> · The open-source AI agent workforce</text>';
    body += featurePills(88, 438, 'en');
  }
  const title = zh ? '一个人干不完的活，交给一支机器人团队。｜MengBot 开源 AI 机器人团队工作台' : 'MengBot — Your AI team. Not another chat box.';
  const desc = zh ? '深靛紫与极光色的 MengBot 主视觉：鹿角应用标志、极光铃铛核心与五位机器人角色围绕工作台轨道协作。' : 'MengBot hero artwork: the purple deer app mark as a glowing nucleus, orbited by five original colored AI teammate nodes.';
  return svgDoc(W, H, defs, body, title, desc);
}

function buildSocial() {
  const W = 1280, H = 640;
  const orbit = orbitArt({ cx: 1048, cy: 332, rx: 164, ry: 164, hubR: 134, compact: true });
  const bg = backdrop({
    w: W, h: H, ox: 1048, oy: 332, fadeStart: 770, fadeEnd: 1210,
    stars: [[1226, 96, 1.5, '#A9F8EB', .8], [1250, 182, 1.1, '#D4CAFF', .5], [854, 116, 1.25, '#FFD9A3', .62], [845, 512, 1.15, '#FFC7DE', .5], [1227, 530, 1.35, '#8FD3FF', .58], [1168, 88, 1.0, '#FFFFFF', .4], [1234, 598, 1.05, '#D4CAFF', .35], [790, 566, 1.1, '#FFFFFF', .28]],
    sparks: [[1227, 115, 5.0, '#DCD1FF', .82], [860, 137, 3.4, '#FFD9A3', .66], [1218, 543, 3.2, '#A9F8EB', .56], [910, 82, 2.5, '#B9A6FF', .5]]
  });
  let defs = bg.defs + orbit.defs;
  defs += '<linearGradient id="titleAurora" x1="326" y1="200" x2="756" y2="280" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#E2D4FF"/><stop offset=".28" stop-color="#B9A6FF"/><stop offset=".62" stop-color="#86D9F4"/><stop offset="1" stop-color="#5EEAD4"/></linearGradient>';
  let body = bg.body + orbit.body;
  body += brandLockup(72, 56, 60, 42, true, 187);
  body += '<text x="72" y="250" font-family="' + FONT.en + '" font-size="112" font-weight="700" fill="#FAF8FF" letter-spacing="-2.2">Your <tspan fill="url(#titleAurora)">AI team.</tspan></text>';
  body += '<text x="72" y="358" font-family="' + FONT.en + '" font-size="112" font-weight="700" fill="#FAF8FF" letter-spacing="-2.2">Not another</text>';
  body += '<text x="72" y="466" font-family="' + FONT.en + '" font-size="112" font-weight="700" fill="#FAF8FF" letter-spacing="-2.2">chat box.</text>';
  body += '<text x="73" y="535" font-family="' + FONT.en + '" font-size="31" font-weight="600" fill="#F0EAFF" letter-spacing=".2">Open-source AI agent workforce</text>';
  body += '<text x="73" y="589" font-family="' + FONT.zh + '" font-size="25.5" font-weight="400" fill="#C7BBE0" letter-spacing=".2">一个人干不完的活，交给一支机器人团队。</text>';
  body += text(1048, 556, '角色 · 记忆 · 工具 · 工位', { font: FONT.zh, size: 17, weight: 700, fill: '#CFC2F1', anchor: 'middle', ls: 1.8, opacity: 0.8 });
  return svgDoc(W, H, defs, body, 'MengBot — Your AI team. Not another chat box.', 'GitHub social preview: MengBot, the open-source AI agent workforce. Five colored teammate nodes orbit a glowing purple deer nucleus.');
}

// ---------- Rendering pipeline ----------
async function encodeAsset(name, svg) {
  const svgPath = path.join(OUT, name + '.svg');
  const pngPath = path.join(OUT, name + '.png');
  fs.writeFileSync(svgPath, svg, 'utf8');
  const r = new Resvg(svg, {
    font: { loadSystemFonts: true, defaultFontFamily: 'Segoe UI' },
    shapeRendering: 2, textRendering: 1, imageRendering: 0, logLevel: 'warn'
  }).render();
  const raw = r.asPng();
  let png = raw;
  let jpgBytes = 0;
  if (name === 'social-preview') {
    // Full-colour PNG first; palette quantisation only if needed to stay below GitHub's 1 MB upload ceiling.
    png = await sharp(raw).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
    if (png.length >= 1000 * 1000) {
      png = await sharp(raw).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10, palette: true, quality: 96, dither: 0.75 }).toBuffer();
    }
    const jpg = await sharp(raw).jpeg({ quality: 94, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
    fs.writeFileSync(path.join(OUT, 'social-preview.jpg'), jpg);
    jpgBytes = jpg.length;
  } else {
    png = await sharp(raw).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
  }
  fs.writeFileSync(pngPath, png);
  return { name, svgBytes: Buffer.byteLength(svg), pngBytes: png.length, jpgBytes, rawBytes: raw.length, width: r.width, height: r.height };
}

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const wanted = (name) => only.length === 0 || only.includes(name);
  const jobs = [
    ['hero-zh', () => buildHero('zh')],
    ['hero-en', () => buildHero('en')],
    ['social-preview', () => buildSocial()],
    ['architecture', () => buildArchitecture()],
    ['workflow', () => buildWorkflow()]
  ];
  const report = [];
  for (const [name, build] of jobs) {
    if (!wanted(name)) continue;
    if (typeof build !== 'function') continue;
    const svg = build();
    if (!svg) continue;
    const info = await encodeAsset(name, svg);
    report.push(info);
    console.log(name + ': ' + info.width + 'x' + info.height + ' | svg ' + info.svgBytes + ' B | png ' + info.pngBytes + ' B (raw ' + info.rawBytes + ')' + (info.jpgBytes ? ' | jpg ' + info.jpgBytes + ' B' : ''));
  }
  if (report.length === 0) console.log('Nothing generated.');
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

// ---------- Architecture overview (1400 x 760) ----------
function buildArchitecture() {
  const W = 1400, H = 760;
  let defs = '', body = '';
  defs += '<linearGradient id="archBg" x1="0" y1="0" x2="1400" y2="760" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#090614"/><stop offset=".5" stop-color="#090817"/><stop offset="1" stop-color="#0A0A1A"/></linearGradient>';
  defs += '<radialGradient id="archGlowA" cx="150" cy="20" r="620" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".21"/><stop offset=".55" stop-color="#6C4CFF" stop-opacity=".055"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="archGlowB" cx="1320" cy="730" r="530" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".085"/><stop offset=".55" stop-color="#5EEAD4" stop-opacity=".025"/><stop offset="1" stop-color="#5EEAD4" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="archGlowC" cx="1280" cy="40" r="430" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF9EC4" stop-opacity=".06"/><stop offset=".6" stop-color="#FF9EC4" stop-opacity=".018"/><stop offset="1" stop-color="#FF9EC4" stop-opacity="0"/></radialGradient>';
  defs += '<pattern id="archDots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#D9CCFF"/></pattern>';
  defs += '<linearGradient id="wbBg" x1="52" y1="196" x2="1004" y2="282" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1D1545"/><stop offset=".52" stop-color="#161132"/><stop offset="1" stop-color="#110E24"/></linearGradient>';
  defs += '<linearGradient id="wsBg" x1="52" y1="302" x2="1004" y2="472" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#102A2D"/><stop offset=".48" stop-color="#0D1D26"/><stop offset="1" stop-color="#101427"/></linearGradient>';
  defs += '<linearGradient id="routeBg" x1="52" y1="492" x2="1004" y2="626" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#271C2D"/><stop offset=".5" stop-color="#1C1524"/><stop offset="1" stop-color="#131021"/></linearGradient>';
  defs += '<linearGradient id="provBg" x1="52" y1="646" x2="1004" y2="722" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#102238"/><stop offset=".52" stop-color="#0F192C"/><stop offset="1" stop-color="#101326"/></linearGradient>';
  defs += '<linearGradient id="dataCardBg" x1="1028" y1="124" x2="1348" y2="330" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#10262C"/><stop offset=".55" stop-color="#0E1A24"/><stop offset="1" stop-color="#0C1320"/></linearGradient>';
  defs += '<linearGradient id="deployCardBg" x1="1028" y1="348" x2="1348" y2="464" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1D1840"/><stop offset=".58" stop-color="#171532"/><stop offset="1" stop-color="#121124"/></linearGradient>';
  defs += '<linearGradient id="secCardBg" x1="1028" y1="482" x2="1348" y2="722" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2A1A2D"/><stop offset=".5" stop-color="#201523"/><stop offset="1" stop-color="#15111F"/></linearGradient>';

  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#archBg)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#archGlowA)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#archGlowC)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#archGlowB)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#archDots)" opacity=".34"/>';

  // Header
  body += appIcon(52, 31, 50);
  body += text(116, 67, 'MengBot 架构一览', { font: FONT.zh, size: 34, weight: 700, fill: C.white });
  body += text(117, 92, 'How MengBot fits together', { size: 16.5, weight: 600, fill: '#BDB0E4', ls: 0.35 });
  body += '<rect x="1128" y="50" width="220" height="34" rx="17" fill="#5EEAD4" fill-opacity=".065" stroke="#5EEAD4" stroke-opacity=".24" stroke-width="1"/>';
  body += '<circle cx="1145" cy="67" r="2.5" fill="#5EEAD4"/>';
  body += text(1157, 70.8, 'OPEN SOURCE · LOCAL-FIRST', { size: 10.2, weight: 700, fill: '#A6EFE3', ls: 1.2 });

  // Vertical flow connectors (drawn before bands; only the gaps show).
  const downArrow = (y1, y2) => '<path d="M528 ' + (y1 + 2) + 'V' + (y2 - 4) + '" stroke="#9488D2" stroke-opacity=".82" stroke-width="1.6" stroke-linecap="round"/><path d="M522.2 ' + (y2 - 7) + 'L528 ' + (y2 - 0.6) + 'L533.8 ' + (y2 - 7) + '" fill="none" stroke="#B4A8E8" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>';
  [[176, 196], [282, 302], [472, 492], [626, 646]].forEach((p) => { body += downArrow(p[0], p[1]); });

  // 00 — People
  body += '<rect x="376" y="124" width="304" height="52" rx="26" fill="#131128" fill-opacity=".9" stroke="#D4CAFF" stroke-opacity=".18" stroke-width="1.1"/>';
  body += icon('users', 402, 139.5, 21, C.lavender, 1.8);
  body += text(433, 157.4, '用户 / 团队', { font: FONT.zh, size: 19.5, weight: 700, fill: C.white });
  body += '<path d="M546 140.5V158.5" stroke="#FFFFFF" stroke-opacity=".16" stroke-width="1"/>';
  body += text(558, 153.8, 'PEOPLE & TEAMS', { size: 9.6, weight: 700, fill: '#B9A6FF', ls: 1.15, opacity: 0.86 });

  // 01 — Workbench
  body += '<rect x="52.5" y="196.5" width="951" height="85" rx="21.5" fill="url(#wbBg)" stroke="#B9A6FF" stroke-opacity=".31" stroke-width="1.1"/>';
  body += text(80, 239.5, 'MengBot 工作台', { font: FONT.zh, size: 25, weight: 700, fill: C.white });
  body += text(81, 258.8, 'WORKBENCH · EXPERIENCE LAYER', { size: 9.9, weight: 700, fill: '#C3B5FF', ls: 1.5, opacity: 0.82 });
  const surfaces = [
    { label: 'Desktop · Electron', w: 190, icon: 'monitor', tw: 132, zh: false },
    { label: 'Web', w: 94, icon: 'globe', tw: 33, zh: false },
    { label: 'Browser · PWA', w: 171, icon: 'browser', tw: 107, zh: false },
    { label: '自托管', w: 108, icon: 'server', tw: 47, zh: true }
  ];
  let sx = 389;
  surfaces.forEach((s) => {
    body += '<rect x="' + sx + '" y="218" width="' + s.w + '" height="42" rx="13" fill="#B9A6FF" fill-opacity=".075" stroke="#B9A6FF" stroke-opacity=".23" stroke-width="1.05"/>';
    body += icon(s.icon, sx + 16, 230, 17.5, '#C7BBFF', 1.85);
    body += text(sx + 16 + 17.5 + 8, s.zh ? 244.6 : 244.2, s.label, { font: s.zh ? FONT.zh : FONT.en, size: 16.2, weight: s.zh ? 700 : 600, fill: '#F3EEFF' });
    sx += s.w + 10;
  });

  // 02 — Team workspace
  body += '<rect x="52.5" y="302.5" width="951" height="169" rx="21.5" fill="url(#wsBg)" stroke="#5EEAD4" stroke-opacity=".29" stroke-width="1.1"/>';
  body += text(80, 334, '机器人团队工作区', { font: FONT.zh, size: 25, weight: 700, fill: '#F7FBFF' });
  body += text(81, 350.8, 'TEAM WORKSPACE', { size: 9.9, weight: 700, fill: '#8EE2D5', ls: 1.55, opacity: 0.88 });
  body += '<rect x="778" y="316" width="204" height="31" rx="15.5" fill="#5EEAD4" fill-opacity=".07" stroke="#5EEAD4" stroke-opacity=".2" stroke-width="1"/>';
  body += text(880, 336.2, '角色 · 记忆 · 工具 · 工位', { font: FONT.zh, size: 13.1, weight: 700, fill: '#A9EFE4', anchor: 'middle', ls: 1.0, opacity: 0.94 });
  const modules = [
    { zh: '角色 / 工位', en: 'ROLES & WORKSTATIONS', icon: 'robot' },
    { zh: '会话与群聊', en: 'SESSIONS & GROUP CHAT', icon: 'chat' },
    { zh: '任务与定时', en: 'TASKS & SCHEDULES', icon: 'calendarCheck' },
    { zh: '记忆 / 工作区文件', en: 'MEMORY & WORKSPACE FILES', icon: 'folderSpark' },
    { zh: '技能 / 工具 / MCP', en: 'SKILLS · TOOLS · MCP', icon: 'terminal' },
    { zh: '连接器', en: 'CONNECTORS', icon: 'link' }
  ];
  modules.forEach((m, i) => {
    const tx = 76 + (i % 3) * 306, ty = i < 3 ? 366 : 418, cy = ty + 22;
    body += '<rect x="' + tx + '" y="' + ty + '" width="292" height="44" rx="12" fill="#FFFFFF" fill-opacity=".048" stroke="#FFFFFF" stroke-opacity=".085" stroke-width="1"/>';
    body += '<rect x="' + (tx + 12) + '" y="' + (ty + 8) + '" width="28" height="28" rx="9" fill="#5EEAD4" fill-opacity=".105" stroke="#5EEAD4" stroke-opacity=".19" stroke-width="1"/>';
    body += icon(m.icon, tx + 17, ty + 13, 18, '#70E8D6', 1.85);
    body += text(tx + 50, cy - 0.6, m.zh, { font: FONT.zh, size: 15.5, weight: 700, fill: '#F5F3FC' });
    body += text(tx + 50, cy + 12.1, m.en, { size: 9.1, weight: 700, fill: '#91D9CE', ls: 1.05, opacity: 0.9 });
  });

  // 03 — Model routing
  body += '<rect x="52.5" y="492.5" width="951" height="133" rx="21.5" fill="url(#routeBg)" stroke="#FFB86B" stroke-opacity=".30" stroke-width="1.1"/>';
  body += text(80, 524.5, '模型路由层', { font: FONT.zh, size: 25, weight: 700, fill: '#FFF7F1' });
  body += text(81, 541.2, 'MODEL ROUTING LAYER', { size: 9.9, weight: 700, fill: '#FFC58A', ls: 1.55, opacity: 0.86 });
  // Aggregation
  body += '<rect x="76" y="550" width="208" height="61" rx="13" fill="#FFFFFF" fill-opacity=".048" stroke="#FFB86B" stroke-opacity=".17" stroke-width="1"/>';
  body += '<rect x="88" y="565.5" width="30" height="30" rx="9" fill="#FFB86B" fill-opacity=".12" stroke="#FFB86B" stroke-opacity=".19" stroke-width="1"/>';
  body += icon('layers', 94, 571.5, 18, '#FFCC91', 1.85);
  body += text(128, 577.2, 'MengBot 聚合', { font: FONT.zh, size: 15.5, weight: 700, fill: '#FFF9F2' });
  body += text(128, 592.1, 'MANAGED AGGREGATION', { size: 9.1, weight: 700, fill: '#E8B884', ls: 1.08, opacity: 0.92 });
  // Bring-your-own OpenAI-compatible instance
  body += '<rect x="298" y="550" width="252" height="61" rx="13" fill="#FFFFFF" fill-opacity=".048" stroke="#FFB86B" stroke-opacity=".17" stroke-width="1"/>';
  body += '<rect x="310" y="565.5" width="30" height="30" rx="9" fill="#FFB86B" fill-opacity=".12" stroke="#FFB86B" stroke-opacity=".19" stroke-width="1"/>';
  body += icon('server', 316, 571.5, 18, '#FFCC91', 1.85);
  body += text(350, 577.2, '自配 OpenAI 兼容实例', { font: FONT.zh, size: 15.5, weight: 700, fill: '#FFF9F2' });
  body += text(350, 592.1, 'OPENAI-COMPATIBLE INSTANCE', { size: 9.1, weight: 700, fill: '#E8B884', ls: 1.08, opacity: 0.92 });
  // Dedicated modality adapters
  body += '<rect x="564" y="550" width="420" height="61" rx="13" fill="#FFB86B" fill-opacity=".055" stroke="#FFB86B" stroke-opacity=".23" stroke-width="1"/>';
  body += text(580, 570.4, '专用适配器', { font: FONT.zh, size: 14.2, weight: 700, fill: '#FFE2C1' });
  body += text(662, 570.2, 'DEDICATED ADAPTERS', { size: 9.1, weight: 700, fill: '#E8B884', ls: 1.3, opacity: 0.94 });
  const adapters = [['Chat', 24], ['TTS', 20], ['ASR', 22], ['Realtime', 46], ['Image', 33], ['Video', 31], ['Judge', 32]];
  let ax = 580;
  adapters.forEach((a) => {
    const aw = a[1] + 18;
    body += '<rect x="' + f(ax) + '" y="579" width="' + aw + '" height="22" rx="11" fill="#FFB86B" fill-opacity=".105" stroke="#FFCF9A" stroke-opacity=".26" stroke-width=".9"/>';
    body += text(ax + 9, 593.8, a[0], { size: 11.2, weight: 700, fill: '#FFE1BA' });
    ax += aw + 8;
  });

  // 04 — Providers
  body += '<rect x="52.5" y="646.5" width="951" height="75" rx="21.5" fill="url(#provBg)" stroke="#8FD3FF" stroke-opacity=".29" stroke-width="1.1"/>';
  body += text(80, 686.3, '模型供应商', { font: FONT.zh, size: 24.5, weight: 700, fill: '#F3FAFF' });
  body += text(81, 702.3, 'MODEL PROVIDERS', { size: 9.9, weight: 700, fill: '#93D4FF', ls: 1.55, opacity: 0.86 });
  body += '<rect x="601" y="665" width="178" height="39" rx="19.5" fill="#8FD3FF" fill-opacity=".075" stroke="#8FD3FF" stroke-opacity=".25" stroke-width="1.05"/>';
  body += icon('globe', 617, 675.2, 18.3, '#9CDBFF', 1.85);
  body += text(645, 691, '国内外主流模型', { font: FONT.zh, size: 17, weight: 700, fill: '#F0F8FF' });
  body += '<rect x="791" y="665" width="191" height="39" rx="19.5" fill="#8FD3FF" fill-opacity=".075" stroke="#8FD3FF" stroke-opacity=".25" stroke-width="1.05"/>';
  body += icon('key', 809, 675.2, 18.3, '#9CDBFF', 1.85);
  body += text(837, 691, 'BYOK · 自带密钥', { font: FONT.zh, size: 17, weight: 700, fill: '#F0F8FF' });

  // Right rail — supporting data, deployment choice and the security boundary (no flow arrows).
  // Data directory
  body += '<rect x="1028.5" y="124.5" width="319" height="205" rx="21.5" fill="url(#dataCardBg)" stroke="#5EEAD4" stroke-opacity=".29" stroke-width="1.1"/>';
  body += '<rect x="1050" y="146" width="40" height="40" rx="12" fill="#5EEAD4" fill-opacity=".12" stroke="#5EEAD4" stroke-opacity=".23" stroke-width="1"/>';
  body += icon('database', 1059, 155, 22, '#70E8D6', 1.8);
  body += text(1104, 165.7, '本地优先数据目录', { font: FONT.zh, size: 21.5, weight: 700, fill: '#F3FBF9' });
  body += text(1105, 183.2, 'LOCAL-FIRST DATA', { size: 10.1, weight: 700, fill: '#80E0D1', ls: 1.3 });
  const dataChips = [
    { label: 'SQLite', icon: 'database', x: 1050, y: 205, latin: true },
    { label: '工作区', icon: 'folder', x: 1194, y: 205, latin: false },
    { label: '附件', icon: 'paperclip', x: 1050, y: 256, latin: false },
    { label: '用量', icon: 'bars', x: 1194, y: 256, latin: false }
  ];
  dataChips.forEach((c) => {
    body += '<rect x="' + c.x + '" y="' + c.y + '" width="132" height="42" rx="11" fill="#FFFFFF" fill-opacity=".048" stroke="#FFFFFF" stroke-opacity=".09" stroke-width="1"/>';
    body += icon(c.icon, c.x + 13, c.y + 13.5, 15, '#7EE7D8', 1.8);
    body += text(c.x + 35, c.y + 26.2, c.label, { font: c.latin ? FONT.en : FONT.zh, size: c.latin ? 14.7 : 15, weight: c.latin ? 600 : 400, fill: '#EEF0FA' });
  });

  // Optional deployment
  body += '<rect x="1028.5" y="348.5" width="319" height="115" rx="21.5" fill="url(#deployCardBg)" stroke="#B9A6FF" stroke-opacity=".30" stroke-width="1.1"/>';
  body += '<rect x="1050" y="369" width="40" height="40" rx="12" fill="#B9A6FF" fill-opacity=".115" stroke="#B9A6FF" stroke-opacity=".23" stroke-width="1"/>';
  body += icon('cloud', 1059, 378, 22, '#CBBDFF', 1.8);
  body += text(1104, 386.7, '可选部署', { font: FONT.zh, size: 21.5, weight: 700, fill: '#F5F1FF' });
  body += text(1105, 403.4, 'OPTIONAL DEPLOYMENT', { size: 9.8, weight: 700, fill: '#C3B3FF', ls: 1.15, opacity: 0.9 });
  body += '<rect x="1050" y="419" width="92" height="30" rx="15" fill="#B9A6FF" fill-opacity=".12" stroke="#B9A6FF" stroke-opacity=".29" stroke-width="1"/>';
  body += text(1096, 439, 'Cloud', { size: 14.7, weight: 600, fill: '#F0EBFF', anchor: 'middle' });
  body += '<rect x="1152" y="419" width="96" height="30" rx="15" fill="#B9A6FF" fill-opacity=".12" stroke="#B9A6FF" stroke-opacity=".29" stroke-width="1"/>';
  body += text(1200, 439.3, '自托管', { font: FONT.zh, size: 15, weight: 700, fill: '#F0EBFF', anchor: 'middle' });

  // Security boundary
  body += '<rect x="1028.5" y="482.5" width="319" height="239" rx="21.5" fill="url(#secCardBg)" stroke="#FF9EC4" stroke-opacity=".29" stroke-width="1.1"/>';
  body += '<rect x="1050" y="504" width="40" height="40" rx="12" fill="#FF9EC4" fill-opacity=".12" stroke="#FF9EC4" stroke-opacity=".23" stroke-width="1"/>';
  body += icon('shieldLock', 1059, 513, 22, '#FFB2D0', 1.8);
  body += text(1104, 524.4, '安全边界', { font: FONT.zh, size: 22, weight: 700, fill: '#FFF7FB' });
  body += text(1105, 542.2, 'SECURITY BOUNDARY', { size: 9.8, weight: 700, fill: '#FFA9CD', ls: 1.22, opacity: 0.9 });
  body += '<path d="M1050 560H1326" stroke="#FFFFFF" stroke-opacity=".09" stroke-width="1"/>';
  // Row 1 — server-side keys
  body += '<circle cx="1068" cy="604" r="16.5" fill="#FF9EC4" fill-opacity=".105" stroke="#FF9EC4" stroke-opacity=".23" stroke-width="1"/>';
  body += icon('key', 1059.5, 595.5, 17, '#FFB2D0', 1.9);
  body += text(1095, 604.4, '密钥留在服务端', { font: FONT.zh, size: 19, weight: 700, fill: '#FFF8FC' });
  body += text(1095, 620.6, 'Keys stay server-side', { size: 11.3, weight: 600, fill: '#D9C7D8', ls: 0.15 });
  // Row 2 — permissions and approvals
  body += '<circle cx="1068" cy="674" r="16.5" fill="#FF9EC4" fill-opacity=".105" stroke="#FF9EC4" stroke-opacity=".23" stroke-width="1"/>';
  body += icon('userCheck', 1059.2, 665.2, 17.6, '#FFB2D0', 1.9);
  body += text(1095, 674.4, '权限 / 审批', { font: FONT.zh, size: 19, weight: 700, fill: '#FFF8FC' });
  body += text(1095, 690.6, 'Permissions / approvals', { size: 11.3, weight: 600, fill: '#D9C7D8', ls: 0.15 });

  return svgDoc(W, H, defs, body,
    'MengBot 架构一览 — How MengBot fits together',
    '架构图：用户或团队使用 MengBot 工作台（Desktop Electron、Web、Browser PWA、自托管，其中 PWA 可由浏览器安装），进入机器人团队工作区；工作区通过模型路由层的 MengBot 聚合、自配 OpenAI 兼容实例与专用适配器连接国内外主流模型和 BYOK。右侧列出本地优先数据目录、可选 Cloud 或自托管部署，以及密钥留在服务端、权限与审批的安全边界。');
}

// ---------- Workflow (optional, 1400 x 480): one brief to a finished deliverable ----------

function buildWorkflow() {
  const W = 1400, H = 480;
  let defs = '', body = '';
  defs += '<linearGradient id="wfBg" x1="0" y1="0" x2="1400" y2="480" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#090614"/><stop offset=".5" stop-color="#0A0818"/><stop offset="1" stop-color="#0B091C"/></linearGradient>';
  defs += '<radialGradient id="wfGlowA" cx="162" cy="26" r="560" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".21"/><stop offset=".55" stop-color="#6C4CFF" stop-opacity=".055"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="wfGlowB" cx="1280" cy="470" r="510" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".075"/><stop offset=".58" stop-color="#5EEAD4" stop-opacity=".02"/><stop offset="1" stop-color="#5EEAD4" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="wfGlowC" cx="870" cy="450" r="430" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFB86B" stop-opacity=".055"/><stop offset=".6" stop-color="#FF9EC4" stop-opacity=".018"/><stop offset="1" stop-color="#FFB86B" stop-opacity="0"/></radialGradient>';
  defs += '<pattern id="wfDots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#D9CCFF"/></pattern>';
  defs += '<linearGradient id="wfTitleGrad" x1="344" y1="86" x2="440" y2="116" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#E2D4FF"/><stop offset=".3" stop-color="#B9A6FF"/><stop offset=".64" stop-color="#86D9F4"/><stop offset="1" stop-color="#5EEAD4"/></linearGradient>';

  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#wfBg)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#wfGlowA)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#wfGlowC)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#wfGlowB)"/>';
  body += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#wfDots)" opacity=".31"/>';

  // Header
  body += appIcon(56, 44, 48);
  body += text(117, 67.5, 'WORKFLOW · 协作流程', { font: FONT.zh, size: 11.5, weight: 700, fill: '#8DE7D8', ls: 1.65, opacity: 0.94 });
  body += text(116, 118, '从一句话到', { font: FONT.zh, size: 46, weight: 700, fill: '#FAF8FF' });
  body += text(346, 118, '交付', { font: FONT.zh, size: 46, weight: 700, fill: 'url(#wfTitleGrad)' });
  body += text(1344, 111, 'One brief. A whole team. A finished deliverable.', { size: 22.5, weight: 600, fill: '#D4CAE8', anchor: 'end', ls: 0.1, opacity: 0.95 });

  const steps = [
    { zh: '拆需求', en: 'UNDERSTAND', desc: '听懂目标，拆成任务', icon: 'tree', accent: '#B9A6FF', light: '#DED4FF' },
    { zh: '分工', en: 'ASSIGN', desc: '按角色分工，各司其职', icon: 'users', accent: '#8FD3FF', light: '#C5E9FF' },
    { zh: '调用工具执行', en: 'EXECUTE', desc: '调用技能与工具执行', icon: 'terminal', accent: '#5EEAD4', light: '#B0F8EE' },
    { zh: '接力 / 验收', en: 'RELAY & ACCEPT', desc: '接力推进，验收把关', icon: 'shieldCheck', accent: '#FFB86B', light: '#FFD9A9' },
    { zh: '产出与沉淀', en: 'DELIVER & RETAIN', desc: '交付成果，沉淀复用', icon: 'package', accent: '#FF9EC4', light: '#FFC9DF' }
  ];
  const top = 198, cardW = 232, cardH = 210;
  // Gradient connectors in the gaps between cards.
  for (let g = 0; g < 4; g++) {
    const mid = 56 + g * 264 + 232 + 16;
    body += '<path d="M ' + (mid - 9) + ' ' + (top + 106) + 'H ' + (mid + 7) + '" stroke="#C0B4EA" stroke-opacity=".70" stroke-width="1.8" stroke-linecap="round"/>';
    body += '<path d="M ' + (mid + 2) + ' ' + (top + 101) + 'L ' + (mid + 8) + ' ' + (top + 106) + 'L ' + (mid + 2) + ' ' + (top + 111) + '" fill="none" stroke="#DAD1FA" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  steps.forEach((s, i) => {
    const x = 56 + i * 264;
    defs += '<linearGradient id="wfCard' + i + '" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="' + s.accent + '" stop-opacity=".205"/><stop offset=".48" stop-color="' + s.accent + '" stop-opacity=".075"/><stop offset="1" stop-color="' + s.accent + '" stop-opacity=".018"/></linearGradient>';
    body += '<g>';
    body += '<rect x="' + x + '" y="' + top + '" width="' + cardW + '" height="' + cardH + '" rx="24" fill="#100D20"/>';
    body += '<rect x="' + x + '" y="' + top + '" width="' + cardW + '" height="' + cardH + '" rx="24" fill="url(#wfCard' + i + ')"/>';
    body += '<rect x="' + (x + 0.6) + '" y="' + (top + 0.6) + '" width="' + (cardW - 1.2) + '" height="' + (cardH - 1.2) + '" rx="23.4" fill="none" stroke="' + s.accent + '" stroke-opacity=".34" stroke-width="1.2"/>';
    // Quiet top edge glint in the step colour.
    body += '<path d="M ' + (x + 28) + ' ' + (top + 1.3) + 'H ' + (x + 106) + '" stroke="' + s.light + '" stroke-opacity=".58" stroke-width="1.6" stroke-linecap="round"/>';
    body += '<rect x="' + (x + 24) + '" y="' + (top + 24) + '" width="48" height="48" rx="14" fill="' + s.accent + '" fill-opacity=".145" stroke="' + s.accent + '" stroke-opacity=".34" stroke-width="1.05"/>';
    body += icon(s.icon, x + 36, top + 36, 24, s.light, 1.95);
    body += text(x + cardW - 24, top + 62, '0' + (i + 1), { size: 48, weight: 700, fill: s.light, anchor: 'end', ls: -1.2, opacity: 0.20 });
    body += text(x + 24, top + 117, s.zh, { font: FONT.zh, size: 25.5, weight: 700, fill: '#FAF9FF' });
    body += text(x + 25, top + 137.5, s.en, { size: 9.8, weight: 700, fill: s.accent, ls: 1.55, opacity: 0.95 });
    body += text(x + 24.5, top + 180.5, s.desc, { font: FONT.zh, size: 15.8, weight: 400, fill: '#CEC5E2' });
    body += '</g>';
  });

  return svgDoc(W, H, defs, body,
    '从一句话到交付 — MengBot 协作流程',
    '五步流程：拆需求、分工、调用工具执行、接力 / 验收、产出与沉淀。接力之后由验收把关，不暗示自动互审；从一句话到交付，不包含任何虚构指标。');
}
