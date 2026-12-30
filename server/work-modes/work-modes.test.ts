import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { buildSystemPrompt } from "../system-prompt.ts";
import { REPLY_HABITS_PROMPT } from "../reply-habits.ts";
import { AGENTS_TOOL_BRIDGE_PROMPT } from "../system-prompt.ts";
import {
  CHAT_MODE_PROMPT,
  MINIMAL_MODE_PROMPT,
  STANDARD_BASELINE_PROMPT,
  STANDARD_DELTA_PROMPT,
  chineseCharacterCount,
  workModePromptPart,
} from "./prompt.ts";
import { builtinPlaybookInstructions, selectBuiltinPlaybooks } from "./playbooks.ts";
import {
  WORK_MODE_ENGINE_SUPPORT,
  nativeCodingPromptForDriver,
  workModeEffectiveScope,
  workModeEngineSupports,
} from "../../shared/work-mode-tools.ts";
import { loadBundledSkills, parseSkillManifest, selectBundledSkills, type BundledSkill } from "../skill/skill-library.ts";

const VOICE_PART = { id: "voice", label: "Voice", text: "\nVoice instructions." };
const SKILL_PART = { id: "skill-instructions", label: "Skill instructions", text: "\nUse the deploy skill." };
const MEMORY_PART = { id: "memory", label: "Memory", text: "\nMEMORY: likes tea." };
const PLAYBOOK_PART = { id: "playbooks", label: "Playbooks", text: "\n<playbook>x</playbook>" };
const COMPUTER_PART = { id: "computer", label: "Computer", text: "\nYou can act on the computer." };

function prompt(workMode?: "standard" | "chat" | "minimal", nativeCodingPrompt?: boolean) {
  return buildSystemPrompt(
    "You are Kiwi.",
    "Be brief.",
    [VOICE_PART, SKILL_PART, MEMORY_PART, PLAYBOOK_PART, COMPUTER_PART],
    undefined,
    workMode === undefined ? undefined : { workMode, nativeCodingPrompt },
  );
}

describe("work mode prompts", () => {
  it("keeps the standard baseline within 600-900 Chinese characters and the others distinct", () => {
    const chars = chineseCharacterCount(STANDARD_BASELINE_PROMPT);
    expect(chars).toBeGreaterThanOrEqual(600);
    expect(chars).toBeLessThanOrEqual(900);
    expect(STANDARD_DELTA_PROMPT.length).toBeLessThan(STANDARD_BASELINE_PROMPT.length);
    expect(new Set([STANDARD_BASELINE_PROMPT, STANDARD_DELTA_PROMPT, CHAT_MODE_PROMPT, MINIMAL_MODE_PROMPT]).size).toBe(4);
    expect(STANDARD_BASELINE_PROMPT).toContain("不编造工具名");
    expect(STANDARD_BASELINE_PROMPT).toContain("验证");
    expect(CHAT_MODE_PROMPT).toContain("联网搜索");
    expect(CHAT_MODE_PROMPT).toContain("网页阅读");
    expect(CHAT_MODE_PROMPT).not.toContain("终端命令");
    expect(MINIMAL_MODE_PROMPT).toContain("终端");
    expect(MINIMAL_MODE_PROMPT).toContain("读取图片");
    expect(MINIMAL_MODE_PROMPT).toContain("不要假设");
  });

  it("returns a PromptPart with id work-mode and picks baseline or delta for standard", () => {
    const baseline = workModePromptPart("standard", { nativeCodingPrompt: false });
    const delta = workModePromptPart("standard", { nativeCodingPrompt: true });
    expect(baseline).toEqual({ id: "work-mode", label: "Work mode", text: STANDARD_BASELINE_PROMPT });
    expect(delta.text).toBe(STANDARD_DELTA_PROMPT);
    expect(workModePromptPart("standard", {}).text).toBe(STANDARD_BASELINE_PROMPT);
    expect(workModePromptPart("chat", { nativeCodingPrompt: true }).text).toBe(CHAT_MODE_PROMPT);
    expect(workModePromptPart("minimal", { nativeCodingPrompt: true }).text).toBe(MINIMAL_MODE_PROMPT);
    // Unknown legacy values read as standard.
    expect(workModePromptPart("bogus" as never, { nativeCodingPrompt: true }).text).toBe(STANDARD_DELTA_PROMPT);
  });
});

describe("buildSystemPrompt work-mode section", () => {
  it("is byte-identical to before when no work mode is passed", () => {
    const built = buildSystemPrompt("You are Kiwi.", "", []);
    expect(built.text).toBe(`You are Kiwi.${REPLY_HABITS_PROMPT}`);
    expect(built.sections.map((section) => section.id)).toEqual(["persona", "reply-habits"]);
    expect(built.stable).toBe(built.text);
  });

  it("puts work-mode after persona and before soul, as a stable section", () => {
    const built = prompt("standard", true);
    expect(built.sections.map((section) => section.id).slice(0, 3)).toEqual(["persona", "work-mode", "soul"]);
    expect(built.sections.find((section) => section.id === "work-mode")!.text).toBe(STANDARD_DELTA_PROMPT);
    expect(built.stable).toContain(STANDARD_DELTA_PROMPT);
    expect(built.volatile).not.toContain(STANDARD_DELTA_PROMPT);
    // Standard mode keeps every existing section.
    for (const id of ["soul", "voice", "skill-instructions", "memory", "playbooks", "computer"]) {
      expect(built.sections.some((section) => section.id === id)).toBe(true);
    }
  });

  it("injects the full baseline for engines without a native coding prompt", () => {
    const built = prompt("standard", false);
    expect(built.sections.find((section) => section.id === "work-mode")!.text).toBe(STANDARD_BASELINE_PROMPT);
  });

  it.each(["chat", "minimal"] as const)("%s keeps only persona, mode prompt, bridge and reply rules", (mode) => {
    const built = buildSystemPrompt(
      "You are Kiwi.",
      "Be brief and always use the deploy script.",
      [VOICE_PART, SKILL_PART, MEMORY_PART, PLAYBOOK_PART, COMPUTER_PART, { id: "gear", label: "Gear", text: "\nGear." }, { id: "files", label: "Files", text: "\nfolder: /x" }, { id: "skills", label: "Skills index", text: "\nSkills." }],
      { env: { MB_AGENTS_TOOL_BRIDGE: "1" } },
      { workMode: mode },
    );
    expect(built.sections.map((section) => section.id)).toEqual(["persona", "work-mode", "tool-bridge", "reply-habits"]);
    expect(built.text).not.toContain("Be brief and always use");
    expect(built.text).not.toContain("deploy skill");
    expect(built.text).not.toContain("likes tea");
    expect(built.text).not.toContain("<playbook>");
    expect(built.text).not.toContain("act on the computer");
    expect(built.text).toContain(AGENTS_TOOL_BRIDGE_PROMPT);
    expect(built.text).toContain(mode === "chat" ? CHAT_MODE_PROMPT : MINIMAL_MODE_PROMPT);
    expect(built.stable).toContain(mode === "chat" ? CHAT_MODE_PROMPT : MINIMAL_MODE_PROMPT);
    expect(built.volatile).toBe("");
  });
});

describe("work mode effective tool scope", () => {
  it("maps abstract capabilities to each engine's own native tool names", () => {
    expect(WORK_MODE_ENGINE_SUPPORT.claudeAgent!.tools["shell.exec"]).toBe("Bash");
    expect(WORK_MODE_ENGINE_SUPPORT.claudeAgent!.tools["image.read"]).toBe("Read");
    expect(workModeEngineSupports("standard", "codex")).toBe(true);
    expect(workModeEngineSupports("chat", "claudeAgent")).toBe(true);
    expect(workModeEngineSupports("minimal", "claudeAgent")).toBe(true);
    expect(workModeEngineSupports("minimal", "piAgent")).toBe(true);
    // Pi has no native web search/fetch tool, so chat is refused.
    expect(workModeEngineSupports("chat", "piAgent")).toBe(false);
    for (const engine of ["codex", "dshGui", "dshDesktop", "grokAgent", "geminiAgent", "openai-compat", "mistral", "unknown-engine", undefined]) {
      expect(workModeEngineSupports("chat", engine)).toBe(false);
      expect(workModeEngineSupports("minimal", engine)).toBe(false);
    }
  });

  it("allows chat only WebSearch and WebFetch on Claude", () => {
    const result = workModeEffectiveScope("chat", undefined, "claudeAgent");
    expect(result).toEqual({ ok: true, scope: { allow: ["native:WebSearch", "native:WebFetch"] }, tools: ["WebSearch", "WebFetch"] });
  });

  it("allows minimal only Bash and Read on Claude, and bash/read on Pi", () => {
    expect(workModeEffectiveScope("minimal", undefined, "claudeAgent")).toEqual({
      ok: true, scope: { allow: ["native:Bash", "native:Read"] }, tools: ["Bash", "Read"],
    });
    expect(workModeEffectiveScope("minimal", undefined, "piAgent")).toEqual({
      ok: true, scope: { allow: ["native:bash", "native:read"] }, tools: ["bash", "read"],
    });
  });

  it("intersects with the owner's selection: explicit deny and a narrower allow both win", () => {
    const denied = workModeEffectiveScope("chat", { deny: ["native:WebFetch", "mcp:notes:*"] }, "claudeAgent");
    expect(denied.ok && denied.scope).toEqual({ allow: ["native:WebSearch"], deny: ["native:WebFetch", "mcp:notes:*"] });
    expect(denied.ok && denied.tools).toEqual(["WebSearch"]);

    const narrowed = workModeEffectiveScope("minimal", { allow: ["native:Read", "mcp:agents:*"] }, "claudeAgent");
    expect(narrowed.ok && narrowed.scope.allow).toEqual(["native:Read"]);
    expect(narrowed.ok && narrowed.tools).toEqual(["Read"]);

    const none = workModeEffectiveScope("minimal", { allow: ["mcp:notes:*"] }, "claudeAgent");
    expect(none.ok && none.scope).toEqual({ allow: [] });
    expect(none.ok && none.tools).toEqual([]);

    const star = workModeEffectiveScope("chat", { allow: ["native:*", "mcp:notes:*"] }, "claudeAgent");
    expect(star.ok && star.scope.allow).toEqual(["native:WebSearch", "native:WebFetch"]);
  });

  it("refuses unsupported engines with a readable error instead of widening", () => {
    for (const [mode, engine] of [["chat", "codex"], ["minimal", "dshGui"], ["chat", "piAgent"], ["minimal", undefined]] as const) {
      const result = workModeEffectiveScope(mode, { allow: ["native:*", "mcp:agents:*"] }, engine);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("work_mode_unsupported");
        expect(result.error).toMatch(/不支持「(纯聊天|极简)」工作模式/);
        expect(result.error).toContain("请改用标准模式或更换引擎");
      }
    }
  });

  it("leaves standard mode's owner scope untouched", () => {
    const scope = { allow: ["native:Read"], deny: ["mcp:x:y"] };
    expect(workModeEffectiveScope("standard", scope, "codex")).toEqual({ ok: true, scope, tools: [] });
  });

  it("knows which engines carry a native coding prompt", () => {
    for (const engine of ["claudeAgent", "codex", "dshGui", "dshDesktop", "piAgent", "grokAgent", "geminiAgent"]) {
      expect(nativeCodingPromptForDriver(engine)).toBe(true);
    }
    for (const engine of ["openai-compat", "mistral", "minimax", "groq", undefined, "unknown-engine"]) {
      expect(nativeCodingPromptForDriver(engine)).toBe(false);
    }
  });
});

describe("built-in playbooks", () => {
  it("matches the three workflows by trigger words in standard mode only", () => {
    expect(selectBuiltinPlaybooks("帮我实现一个新功能：导出报表", "standard").map((p) => p.id)).toEqual(["feature-dev"]);
    expect(selectBuiltinPlaybooks("这个接口一直报错，需要修 bug", "standard").map((p) => p.id)).toEqual(["bug-fix"]);
    expect(selectBuiltinPlaybooks("交付前帮我做一次全面检查", "standard").map((p) => p.id)).toEqual(["pre-delivery-check"]);
    expect(selectBuiltinPlaybooks("implement a feature for export", "standard").map((p) => p.id)).toEqual(["feature-dev"]);
    for (const mode of ["chat", "minimal"] as const) {
      expect(selectBuiltinPlaybooks("帮我实现一个新功能，修 bug，交付前检查", mode)).toEqual([]);
      expect(builtinPlaybookInstructions("fix the bug and deliver", mode)).toBe("");
    }
    expect(selectBuiltinPlaybooks("今天天气怎么样", "standard")).toEqual([]);
  });

  it("renders matched playbooks as process guidance that grants nothing", () => {
    const rendered = builtinPlaybookInstructions("修复这个 bug", "standard");
    expect(rendered).toContain("<builtin_workflows>");
    expect(rendered).toContain('<playbook name="bug-fix">');
    expect(rendered).toContain("复现问题");
    expect(rendered).toContain("不增加工具、权限或授权");
  });
});

describe("bundled skills by work mode", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));

  it("parses the optional workMode field and ignores unknown manifest fields", () => {
    const base = {
      id: "mb-debugging", name: "Debug", version: "1.0.0", description: "d", defaultEnabled: true,
      triggerTerms: ["bug"], requiredCapabilities: [], futureField: { anything: true },
    };
    expect(parseSkillManifest({ ...base, workMode: "standard" }, "mb-debugging").workMode).toBe("standard");
    expect(parseSkillManifest({ ...base, workMode: "something-else" }, "mb-debugging").workMode).toBeUndefined();
    expect(parseSkillManifest(base, "mb-debugging").workMode).toBeUndefined();
  });

  it("selects bundled skills in standard mode, including the new standard pack when its trigger matches", () => {
    const pack = skills.find((skill) => skill.manifest.id === "mb-debugging");
    expect(pack?.manifest.workMode).toBe("standard");
    const selected = selectBundledSkills("please help debug this failing bug", [], skills, "standard");
    expect(selected.map((skill) => skill.manifest.id)).toContain("mb-debugging");
    const legacy = selectBundledSkills("create a verification skill", ["skillAuthoring"], skills, "standard");
    expect(legacy.length).toBeGreaterThan(0);
  });

  it("loads no bundled skills in chat or minimal, not even the legacy four", () => {
    const legacyText = "create-verification data-dashboards phone-harness social-posts bug debug review test git pr web";
    const capabilities = ["skillAuthoring", "phoneMcp"];
    expect(selectBundledSkills(legacyText, capabilities, skills, "standard").length).toBeGreaterThan(0);
    expect(selectBundledSkills(legacyText, capabilities, skills, "chat")).toEqual([]);
    expect(selectBundledSkills(legacyText, capabilities, skills, "minimal")).toEqual([]);
    // Three-argument callers (standard default) behave as before.
    expect(selectBundledSkills(legacyText, capabilities, skills)).toEqual(selectBundledSkills(legacyText, capabilities, skills, "standard"));
    const fake: BundledSkill[] = [{
      manifest: { id: "mb-x", name: "X", version: "1.0.0", description: "d", defaultEnabled: true, triggerTerms: ["bug"], requiredCapabilities: [], workMode: "standard" },
      instructions: "---\nname: mb-x\n---\nbody", directory: "/fake/mb-x",
    }];
    expect(selectBundledSkills("bug", [], fake, "standard").map((s) => s.manifest.id)).toEqual(["mb-x"]);
    expect(selectBundledSkills("bug", [], fake, "chat")).toEqual([]);
  });
});
