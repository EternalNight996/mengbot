// server/ 正在按域收目录（task-5）：同一个模块的老位置与新位置会并存一段时间。
// 这里只做一件事——给一组候选相对路径，返回第一个真实存在的；都不存在就抛出带全部候选的错误，
// 免得像硬编码路径那样到运行时才炸（tsc 不检查 .mjs 里的 path.join 字面量）。
// 收目录结束后（server/bot-package.ts、server/apps-cn.ts 只剩新位置），把候选收成一条即可。
import fs from "node:fs";
import path from "node:path";

/**
 * @param {string} root 仓库根目录
 * @param {...string[]} candidates 每组是一个相对 server/ 的路径段，按优先顺序排列
 * @returns {string} 第一个存在的绝对路径
 */
export function serverFile(root, ...candidates) {
  for (const segments of candidates) {
    const file = path.join(root, "server", ...segments);
    if (fs.existsSync(file)) return file;
  }
  throw new Error("找不到 server 模块：" + candidates.map((s) => path.join("server", ...s)).join(" | "));
}
