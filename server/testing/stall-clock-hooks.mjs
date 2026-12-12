// Loaded with --import in isolated fixtures when MB_TEST_STALL_CLOCK=1: once the fixture writes
// <data dir>/stall-turns, every then-silent turn with no tool running has spent the stall window, and the
// watchdog sweeps every 50 ms. No authorization or dispatch decision changes.
import { registerHooks } from 'node:module';
import { join } from 'node:path';
const dataDir = process.env.MB_DATA_DIR;
if (!dataDir || dataDir !== process.env.HOME || process.env.MB_TEST_STALL_CLOCK !== '1') {
  throw new Error('The stall clock requires an explicitly isolated fixture');
}
const marker = join(dataDir, 'stall-turns');
// 守护时钟的接缝可能在 index.ts，也可能在拆分后的 runtime/chat.ts —— 两个都检查。
const seams = [
  new URL('../index.ts', import.meta.url).href,
  new URL('../runtime/chat.ts', import.meta.url).href,
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!seams.includes(url)) return result;
    const source = String(result.source);
    // The watchdog is the server's only interval with this period.
    const anchor = 'checkMs: 60_000,';
    if (!source.includes(anchor)) return result;   // 这个模块不是守护时钟的宿主
    if (source.split(anchor).length !== 2) throw new Error('Stall watchdog clock seam changed');
    return { ...result, source: `import { existsSync as stallMarkerExists } from 'node:fs';\n` + source.replace(anchor,
      `checkMs: 50, now: () => Date.now() + (stallMarkerExists(${JSON.stringify(marker)}) ? TURN_STALL_MS : 0),`) };
  },
});
