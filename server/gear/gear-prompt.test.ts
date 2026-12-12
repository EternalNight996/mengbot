import { expect, it } from "vitest";

import { gearHeading, gearSystemPrompt } from "./gear-prompt.ts";
import { localGearSection } from "./gear-table.ts";

const mirror = localGearSection;
/** What every stage line ends with: the tool call the stage asks for. */
const STAGE_CALL = '：`purge_search q="';

it("adds nothing for no gear, a missing field, or a value it does not know", () => {
  expect([undefined, "", "nope", " recon", "RECON", 7, null, { gear: "recon" }]
    .map((value) => gearSystemPrompt(value as never, mirror))).toEqual(["", "", "", "", "", "", "", ""]);
  expect(gearHeading(undefined)).toBe("");
});

it("names the gear and lists every stage with the words purge_search takes", () => {
  const text = gearSystemPrompt("recon", mirror);
  expect(text).toContain("## 装备（按任务选用；动手前先 purge_search 查，不凭记忆编命令）");
  expect(text).toContain("本次装配：侦察刀。被动收集、资产测绘、指纹识别；只读，不碰目标。");
  expect(text).toContain("### 侦察刀（recon）— 4 阶段");
  for (const stage of ["被动收集", "指纹识别", "资产图谱", "攻击面清单"]) expect(text).toContain(stage + STAGE_CALL);
  expect(text).toContain("### 三条纪律");
  expect(text).toContain("purge_absorb");
  expect(text.endsWith("\n")).toBe(true);
});

it("quotes the stage table its source hands it, so a live /api/gear/<id> wins over the mirror", () => {
  const text = gearSystemPrompt("re", () => '### 远端逆向研究（re）— 1 阶段\n- 远端阶段：`purge_search q="X"`');
  expect(text).toContain("### 远端逆向研究（re）— 1 阶段");
  expect(text).toContain("远端阶段");
  expect(text).not.toContain("### 逆向研究（re）— 4 阶段");
});

it("keeps a gear with no stages honest", () => {
  const text = gearSystemPrompt("custom", mirror);
  expect(text).toContain("本次装配：自定义。");
  expect(text).toContain("0 阶段");
  expect(text).not.toContain(STAGE_CALL);
});

it("starts its own paragraph so the sections before it are untouched", () => {
  expect(gearSystemPrompt("radio", mirror).startsWith("\n\n## 装备")).toBe(true);
});
