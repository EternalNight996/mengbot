import { describe, expect, it } from "vitest";
import { assembleCallContext, renderCallBackground, type CallLongTermSources } from "./call-context.ts";
import { buildCallInstructions, seedRealtimeVideoGuidance, seeduplexLiveInstructions } from "./call-instructions.ts";
import { domesticLiveInstructions } from "./live-domestic-call.ts";
import { SEEDUPLEX_INSTRUCTIONS_MAX } from "./live-seeduplex.ts";

const bot = { name: "小光", title: "私人助理", description: "帮主人处理日常事务。" };
const longTerm: CallLongTermSources = {
  profile: 'The person in this conversation is "小林". About the user: 小林是一名医生，喜欢简短回答。',
  memory: "- 用户叫小林，是一名医生。\n- 用户的猫叫团子。",
  teamMemory: "Team memory: the team ships on Fridays.",
  sharedNotes: "Shared notes: the team uses pnpm.",
};
const path = [
  { id: "u1", role: "user", kind: "text", text: "我之前说我叫什么？" },
  { id: "b1", role: "bot", kind: "text", text: "你叫小林，是一名医生。" },
  { id: "u2", role: "user", kind: "text", text: "对，帮我记住我喜欢喝美式。" },
  { id: "b2", role: "bot", kind: "text", text: "好的，记住了。" },
  { id: "c1", role: "bot", kind: "compaction", compaction: { summary: "早期摘要：用户在准备一个医学讲座。", foldedThroughId: "b1", firstKeptId: "u2" } },
];

describe("SeedRealtime AV video guidance", () => {
  it("tells the model that live desktop frames are visible and separates seeing from acting", () => {
    const desktop = seedRealtimeVideoGuidance("desktop");
    expect(desktop).toContain("live desktop screen video");
    expect(desktop).toContain("newest frame is part of your current context");
    expect(desktop).toContain("Never say you cannot see their screen");
    expect(desktop).toContain("Seeing the feed does not let you operate their computer");
    expect(seedRealtimeVideoGuidance("camera")).toContain("live camera video");
    expect(desktop).not.toContain("call mengbot_operate");
    const delegated = seedRealtimeVideoGuidance("desktop", true);
    expect(delegated).toContain("only a 720p overview");
    expect(delegated).toContain("call mengbot_operate with their full request");
  });
});

describe("Seeduplex instructions: the bot itself answers, never a mouthpiece", () => {
  it("carries persona, style and background notes and never the MOSS-only delegation template", () => {
    const context = assembleCallContext({ path, longTerm });
    const text = buildCallInstructions({ protocol: "seeduplex", bot, role: { name: "小光同学", prompt: "说话温柔，称呼对方为您。" }, context });
    expect(text).toContain("You are 小光同学, 私人助理");
    expect(text).toContain("说话温柔，称呼对方为您。");
    expect(text).toContain("You are the bot itself");
    expect(text).toContain("About the user");
    expect(text).toContain("用户叫小林，是一名医生");
    expect(text).toContain("Saved long-term memory (MEMORY.md)");
    expect(text).toContain("用户的猫叫团子");
    expect(text).toContain("Earlier conversation summary");
    expect(text).toContain("用户在准备一个医学讲座");
    expect(text).toContain("Team memory");
    expect(text).toContain("ships on Fridays");
    expect(text).toContain("Shared notes");
    expect(text).toContain("pnpm");
    expect(text).not.toContain("You are only the voice");
    expect(text).not.toContain("delegate it to the backend");
    expect(text).not.toContain("When the backend's answer arrives");
  });

  it("tells the model plainly it cannot act when the switch is off, and never mentions a tool it does not have", () => {
    const context = assembleCallContext({ path, longTerm });
    const off = buildCallInstructions({ protocol: "seeduplex", bot, role: {}, context, toolsEnabled: false });
    expect(off).toContain("Right now you cannot act for the person");
    expect(off).toContain("not enabled for this call");
    expect(off).toContain("do not promise to do it");
    expect(off).not.toContain("mengbot_operate");
    const defaulted = seeduplexLiveInstructions(bot, {});
    expect(defaulted).toContain("Right now you cannot act for the person");
    expect(defaulted).not.toContain("mengbot_operate");
    expect(defaulted).toContain("You are 小梦, 私人助理");
    expect(defaulted).not.toContain("You are 小光");
  });

  it("declares the single bridge tool only when tools are enabled, with honest success/failure wording", () => {
    const context = assembleCallContext({ path, longTerm });
    const on = buildCallInstructions({ protocol: "seeduplex", bot, role: { name: "小光" }, context, toolsEnabled: true });
    expect(on).toContain("call the tool mengbot_operate");
    expect(on).toContain("ok: true");
    expect(on).toContain("ok: false");
    expect(on).not.toContain("Right now you cannot act for the person");
    expect(on).not.toContain("You are only the voice");
  });
});

describe("instruction budget: fixed rules survive long style and long memory", () => {
  const hugeStyle = "温".repeat(8_000);
  const hugeBackground: CallLongTermSources = { profile: "p".repeat(9_000), memory: "记".repeat(9_000), teamMemory: "t".repeat(9_000), sharedNotes: "s".repeat(9_000) };
  it("Seeduplex: rules first, style clipped, background inside 16,000 characters, never a silent cut of the rules", () => {
    const context = assembleCallContext({ path, memory: { historyTurns: 0 }, longTerm: hugeBackground });
    const fullStyle = "STYLE-" + hugeStyle + "-END";
    const text = buildCallInstructions({ protocol: "seeduplex", bot, role: { name: "小光", prompt: fullStyle }, context, toolsEnabled: true });
    expect(text.length).toBeLessThanOrEqual(SEEDUPLEX_INSTRUCTIONS_MAX);
    expect(text).toContain("You are the bot itself");
    expect(text).toContain("call the tool mengbot_operate");
    // The closing rule is the last line of the fixed rules, so a silent tail cut would remove it.
    expect(text).toContain("keep replies natural and to one or two sentences");
    expect(text).toContain("STYLE-");
    expect(text).not.toContain("-END");
    expect(text).toContain("Background notes supplied by MengBot");
    expect(text).toContain("## Saved long-term memory (MEMORY.md)");
    // The style line sits right under the opening persona; the background notes come after all the fixed rules.
    expect(text.indexOf("You are 小光, 私人助理")).toBeLessThan(text.indexOf("STYLE-"));
    expect(text.indexOf("STYLE-")).toBeLessThan(text.indexOf("You are the bot itself"));
    expect(text.indexOf("You are the bot itself")).toBeLessThan(text.indexOf("Background notes supplied by MengBot"));
    expect(text.length).toBeGreaterThan(SEEDUPLEX_INSTRUCTIONS_MAX - 1_000);
  });
  it("Seeduplex without background keeps the whole style when it fits", () => {
    const context = assembleCallContext({ path: [], memory: { historyTurns: 0 }, longTerm: null });
    const style = "温".repeat(8_000);
    const text = buildCallInstructions({ protocol: "seeduplex", bot, role: { name: "小光", prompt: style }, context });
    expect(text).toContain(style);
    expect(text.length).toBeLessThanOrEqual(SEEDUPLEX_INSTRUCTIONS_MAX);
    expect(text).toContain("keep replies natural and to one or two sentences");
  });
  it("MOSS keeps its delegation prompt and fits style + background inside the 8,000-character session.update limit", () => {
    const context = assembleCallContext({ path, memory: { historyTurns: 0 }, longTerm: hugeBackground });
    const text = buildCallInstructions({ protocol: "moss", bot, role: { name: "小秘书", prompt: "温".repeat(8_000) }, context });
    expect(text.length).toBeLessThanOrEqual(8_000);
    expect(text).toContain("You are only the voice");
    expect(text).toContain("delegate it to the backend at once");
    expect(text).toContain("When the backend's answer arrives");
    // The last fixed rule survives even with the longest style and memory: the old tail slice would have lost it.
    expect(text).toContain("Speak the language the user speaks, keep replies to one or two sentences, and stop when the user interrupts.");
    expect(text).toContain("Saved long-term memory (MEMORY.md)");
    expect(text).toContain("About the user");
  });
  it("MOSS with notes but a short style still equals the delegation prompt with notes appended", () => {
    const context = assembleCallContext({ path, memory: { historyTurns: 0 }, longTerm: { memory: "- 用户叫小林。" } });
    const text = buildCallInstructions({ protocol: "moss", bot, role: { name: "小秘书", prompt: "说话温柔。" }, context });
    expect(text.startsWith(domesticLiveInstructions(bot, { name: "小秘书", prompt: "说话温柔。" }))).toBe(true);
    expect(text.length).toBeLessThanOrEqual(8_000);
    expect(text).toContain("- 用户叫小林。");
    expect(text.slice(domesticLiveInstructions(bot, { name: "小秘书", prompt: "说话温柔。" }).length)).toContain(renderCallBackground(context.background, 3_000).slice(0, 50));
  });
  it("a tiny explicit limit never cuts the fixed Seeduplex rules", () => {
    const context = assembleCallContext({ path: [], memory: { historyTurns: 0 }, longTerm: { memory: "m".repeat(2_000) } });
    const text = buildCallInstructions({ protocol: "seeduplex", bot, role: { prompt: "温".repeat(500) }, context, limit: 400, toolsEnabled: false });
    expect(text).toContain("Right now you cannot act for the person");
    expect(text).toContain("keep replies natural and to one or two sentences");
  });
});
