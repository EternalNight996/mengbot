// Pull the Tencent Cloud MCP square's first page (30 entries) into data/mcp-tencent.json.
// The page is Next.js SSR; the JSON lives in __NEXT_DATA__. Pagination is client-side only for now.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const iconDir = path.join(root, 'assets', 'icons', 'tencent');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const res = await fetch('https://cloud.tencent.com/developer/mcp', { headers: { 'user-agent': UA } });
const html = await res.text();
const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
if (!m) { console.error('no __NEXT_DATA__'); process.exit(1); }
const data = JSON.parse(m[1]);
const list = data.props.pageProps.mcp.list || [];
console.log('tencent entries:', list.length, 'total:', data.props.pageProps.mcp.total);

fs.mkdirSync(iconDir, { recursive: true });
const items = [];
for (const x of list) {
  const id = 'tencent/' + x.mcpId;
  const safe = String(x.mcpId);
  let icon = null;
  if (x.iconUrl) {
    try {
      const r = await fetch(x.iconUrl, { headers: { 'user-agent': UA } });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 100) {
          fs.writeFileSync(path.join(iconDir, safe + '.png'), buf);
          icon = '/assets/icons/tencent/' + safe + '.png';
        }
      }
    } catch {}
  }
  items.push({
    id,
    kind: 'mcp',
    title: x.title || x.mcpName,
    summary: (x.abstract || '').slice(0, 240),
    description: x.abstract || '',
    category: (x.categoryList && x.categoryList[0] && x.categoryList[0].name) || 'MCP',
    published: (x.createdAt || '').slice(0, 10),
    tags: (x.categoryList || []).map(function (c) { return c.name; }),
    regions: ['cn'],
    author: { name: x.srcAuthor || '腾讯云 MCP 广场', url: 'https://cloud.tencent.com/developer/mcp' },
    source: { type: 'tencent', url: 'https://cloud.tencent.com/developer/mcp/server/' + x.mcpId, license: 'See source' },
    icon,
    extra: { views: x.readNum, publisher: x.srcAuthor, hosted: x.isHosted, verified: x.isVerified },
  });
}
fs.writeFileSync(path.join(root, 'data', 'mcp-tencent.json'), JSON.stringify(items, null, 2) + '\n', 'utf8');
console.log('wrote', items.length, '-> data/mcp-tencent.json');
