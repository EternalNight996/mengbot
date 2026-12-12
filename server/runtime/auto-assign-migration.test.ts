// server/runtime/auto-assign-migration.test.ts
// 迁移测试单独成条（产品经理要求，不混进算法测试）：
// newBots.autoAssign 未设置 → 开启；显式 false → 关闭；true → 开启。
// 除纯语义外，还守住三处接线，防止有人改回 `=== true`。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { autoAssignEnabled } from "./auto-assign.ts";
import { parseStoredConfig } from "../config.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const source = (relative: string) => readFileSync(join(ROOT, relative), "utf8");

describe("迁移：newBots.autoAssign 默认开启", () => {
  it("老配置完全没有 newBots：有效值为开启", () => {
    const cfg = parseStoredConfig({});
    expect(cfg.newBots?.autoAssign).toBeUndefined();
    expect(autoAssignEnabled(cfg.newBots?.autoAssign)).toBe(true);
  });

  it("显式 false：保持关闭（升级不能把用户关掉的打开）", () => {
    const cfg = parseStoredConfig({ newBots: { autoAssign: false } });
    expect(cfg.newBots?.autoAssign).toBe(false);
    expect(autoAssignEnabled(cfg.newBots?.autoAssign)).toBe(false);
  });

  it("显式 true：开启", () => {
    const cfg = parseStoredConfig({ newBots: { autoAssign: true } });
    expect(cfg.newBots?.autoAssign).toBe(true);
    expect(autoAssignEnabled(cfg.newBots?.autoAssign)).toBe(true);
  });
});

describe("迁移：三处接线不得退回 === true", () => {
  it("服务端建员工路径用 autoAssignEnabled 判定", () => {
    const text = source("server/runtime/context.ts");
    expect(text).toMatch(/autoAssignEnabled\(cfg\.newBots\?\.autoAssign\)/);
    expect(text).not.toMatch(/autoAssign\s*===\s*true/);
  });

  it("设置摘要把显式 false 透给客户端，未设置保持缺省", () => {
    const text = source("server/runtime/chat.ts");
    expect(text).toMatch(/cfg\.newBots\?\.autoAssign\s*!==\s*undefined/);
    expect(text).not.toMatch(/autoAssign\s*===\s*true/);
  });

  it("客户端开关按 !== false 读默认值", () => {
    const text = source("src/components/AppSettingsRows.tsx");
    expect(text).toMatch(/state\.config\?\.newBots\?\.autoAssign\s*!==\s*false/);
  });

  it("开关已从「模型/引擎」页移走，只剩实验性功能一处", () => {
    expect(source("src/components/EnginesSettings.tsx")).not.toMatch(/newBots\?\.autoAssign/);
    expect(source("src/components/AppSettingsRows.tsx")).toMatch(/settings\.experimental\.autoAssign/);
  });
});
