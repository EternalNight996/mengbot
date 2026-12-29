import { describe, expect, it } from "vitest";
import {
  composerHashTrigger,
  composerSlashTrigger,
  composerTokenRanges,
  goalTextFromComposer,
  keywordTokenRanges,
  pluginSlashCommands,
  replaceComposerSlashTrigger,
  replaceComposerTrigger,
  skillSlashCommands,
  slashCommandMatches,
  withReferenceTokens,
  type ComposerSlashCommandId,
} from "./composer-commands";
import { enabledSlashSkills } from "./use-slash-skills";

describe("composer slash commands", () => {
  it("opens command search for the unfinished slash token at the caret", () => {
    expect(composerSlashTrigger("/", 1)).toEqual({ query: "", start: 0, end: 1 });
    expect(composerSlashTrigger("/go", 3)).toEqual({ query: "go", start: 0, end: 3 });
    expect(composerSlashTrigger("/goal write", 11)).toBeNull();
  });

  it("opens command search for a slash token later in the message", () => {
    expect(composerSlashTrigger("hello /go", 9)).toEqual({ query: "go", start: 6, end: 9 });
    expect(composerSlashTrigger("first line\n/", 12)).toEqual({ query: "", start: 11, end: 12 });
    expect(composerSlashTrigger("use /stand later", 10)).toEqual({ query: "stand", start: 4, end: 10 });
    expect(composerSlashTrigger("a/b", 3)).toBeNull();
    expect(composerSlashTrigger("see http://x/", 13)).toBeNull();
    expect(
      replaceComposerSlashTrigger("use /stand later", { query: "stand", start: 4, end: 10 }, "/standup "),
    ).toEqual({ text: "use /standup  later", caret: 13 });
  });

  it("does not open inside code, and opens again after it", () => {
    expect(composerSlashTrigger("```\n/st", 7)).toBeNull();
    expect(composerSlashTrigger("`a /st` b", 6)).toBeNull();
    expect(composerSlashTrigger("```\nx\n```\n/st", 13)).toEqual({ query: "st", start: 10, end: 13 });
  });

  it("replaces the active token without losing text after the caret", () => {
    expect(
      replaceComposerSlashTrigger("/go later", { query: "go", start: 0, end: 3 }, ""),
    ).toEqual({ text: " later", caret: 0 });
    expect(
      replaceComposerSlashTrigger("/le", { query: "le", start: 0, end: 3 }, "/learn "),
    ).toEqual({ text: "/learn ", caret: 7 });
  });

  it("turns a manually typed goal command into a goal request", () => {
    expect(goalTextFromComposer("/goal ship the release")).toBe("ship the release");
    expect(goalTextFromComposer("/GOAL\n  investigate the failure")).toBe(
      "investigate the failure",
    );
    expect(goalTextFromComposer("/goalie says hello")).toBeNull();
    expect(goalTextFromComposer("discuss /goal later")).toBeNull();
  });

  it("offers setup as a slash command id and keeps the typed token", () => {
    const id: ComposerSlashCommandId = "setup";
    expect(id).toBe("setup");
    expect(
      replaceComposerSlashTrigger("/se", { query: "se", start: 0, end: 3 }, "/setup "),
    ).toEqual({ text: "/setup ", caret: 7 });
  });

  it("opens on a skill name with digits", () => {
    expect(composerSlashTrigger("/weekly-2", 9)).toEqual({ query: "weekly-2", start: 0, end: 9 });
  });

  it("lists enabled skills as rows after the built-ins, never shadowing one", () => {
    const rows = skillSlashCommands([
      { name: "standup", description: "Writes the weekly standup note." },
      { name: "goal", description: "A skill that happens to be called goal." },
      { name: "release-notes", description: "Drafts release notes." },
    ]);
    expect(rows).toEqual([
      { kind: "skill", id: "release-notes", label: "/release-notes", description: "Drafts release notes." },
      { kind: "skill", id: "standup", label: "/standup", description: "Writes the weekly standup note." },
    ]);
    expect(slashCommandMatches(rows[1]!, "sta")).toBe(true);
    expect(slashCommandMatches(rows[1]!, "WEEKLY")).toBe(true);
    expect(slashCommandMatches(rows[1]!, "release")).toBe(false);
    expect(
      replaceComposerSlashTrigger("/sta", { query: "sta", start: 0, end: 4 }, `${rows[1]!.label} `),
    ).toEqual({ text: "/standup ", caret: 9 });
  });

  it("reads only enabled, named skills from the skills listing", () => {
    expect(enabledSlashSkills({ skills: [
      { name: "standup", description: "Writes the note.", enabled: true },
      { name: "draft", description: "Off for now.", enabled: false },
      { name: 7, description: "broken", enabled: true },
      { name: "bare", enabled: true },
    ] })).toEqual([
      { name: "standup", description: "Writes the note." },
      { name: "bare", description: "" },
    ]);
    expect(enabledSlashSkills(null)).toEqual([]);
  });
});

describe("composer # plugin and #/ keyword tokens", () => {
  it("opens # plugin search only at a word boundary and outside code", () => {
    expect(composerHashTrigger("#", 1)).toEqual({ query: "", start: 0, end: 1 });
    expect(composerHashTrigger("use #jian", 9)).toEqual({ query: "jian", start: 4, end: 9 });
    expect(composerHashTrigger("use #auto_play later", 14)).toEqual({ query: "auto_play", start: 4, end: 14 });
    expect(composerHashTrigger("open notes#st", 13)).toBeNull();
    expect(composerHashTrigger("```\n#jian", 8)).toBeNull();
    expect(composerHashTrigger("`a #st` b", 6)).toBeNull();
    expect(composerSlashTrigger("/weekly_2", 9)).toEqual({ query: "weekly_2", start: 0, end: 9 });
    expect(replaceComposerTrigger("use #jian", { query: "jian", start: 4, end: 9 }, "#jianying ")).toEqual({ text: "use #jianying ", caret: 14 });
  });

  it("lists enabled plugins as # rows, sorted and de-duplicated", () => {
    const rows = pluginSlashCommands([
      { name: "jianying" },
      { name: "automata-playwright" },
      { name: "jianying" },
      { name: "Bad Name" },
      { name: "auto_play" },
    ]);
    expect(rows).toEqual([
      { kind: "plugin", id: "auto_play", label: "#auto_play", description: "" },
      { kind: "plugin", id: "automata-playwright", label: "#automata-playwright", description: "" },
      { kind: "plugin", id: "jianying", label: "#jianying", description: "" },
    ]);
    expect(slashCommandMatches(rows[2]!, "jian")).toBe(true);
    expect(slashCommandMatches(rows[2]!, "#JIAN")).toBe(false);
  });

  it("carries a friendly plugin display name without changing the inserted #token, and finds it by that name", () => {
    const [row] = pluginSlashCommands([{ name: "jianying", description: "剪映 MCP", displayName: "剪映" }]);
    expect(row).toEqual({ kind: "plugin", id: "jianying", label: "#jianying", description: "剪映 MCP", displayName: "剪映" });
    expect(slashCommandMatches(row!, "剪映")).toBe(true);
    expect(slashCommandMatches(row!, "jian")).toBe(true);
    expect(slashCommandMatches(row!, "其它")).toBe(false);
    // A friendly name that only repeats the raw #id is dropped; an empty one is ignored.
    expect(pluginSlashCommands([{ name: "novel", displayName: "#novel" }])[0]).toEqual({ kind: "plugin", id: "novel", label: "#novel", description: "" });
    expect(pluginSlashCommands([{ name: "novel", displayName: "  " }])[0]).toEqual({ kind: "plugin", id: "novel", label: "#novel", description: "" });
    expect(composerHashTrigger("#剪映", 3)).toEqual({ query: "剪映", start: 0, end: 3 });
  });

  it("colours only known completed tokens: #plugin is plugin, /skill is skill; unknown, mid-word and code stay plain", () => {
    const plugins = [{ name: "jianying" }, { name: "automata-playwright" }];
    const skills = [{ name: "standup" }, { name: "video-edit" }];
    expect(composerTokenRanges("用 #jianying 和 /standup 处理", plugins, skills)).toEqual([
      { start: 2, end: 11, kind: "plugin" },
      { start: 14, end: 22, kind: "skill" },
    ]);
    expect(composerTokenRanges("#unknown /unknown", plugins, skills)).toEqual([]);
    expect(composerTokenRanges("notes#jianying path/standup", plugins, skills)).toEqual([]);
    expect(composerTokenRanges("```\n#jianying\n```\n#jianying", plugins, skills)).toEqual([{ start: 18, end: 27, kind: "plugin" }]);
    expect(composerTokenRanges("#jianying和/standup", plugins, skills)).toEqual([]);
    // A plugin written with `/` is not coloured as a skill, and a skill written with `#` is not a plugin.
    expect(composerTokenRanges("/jianying #standup", plugins, skills)).toEqual([]);
  });

  it("colours complete keyword tokens in already-sent text without needing today's plugin/skill list", () => {
    expect(keywordTokenRanges("#jianying 列出我的剪映草稿")).toEqual([{ start: 0, end: 9, kind: "plugin" }]);
    expect(keywordTokenRanges("用 #jianying 和 /canvas-cli 处理")).toEqual([
      { start: 2, end: 11, kind: "plugin" },
      { start: 14, end: 25, kind: "skill" },
    ]);
    expect(keywordTokenRanges("notes#jianying path/unknown")).toEqual([]);
    expect(keywordTokenRanges("```\n#jianying\n```")).toEqual([]);
  });

  it("carries workbench reference tokens into the sent text once, never duplicating a token the person typed", () => {
    expect(withReferenceTokens("列出我的剪映草稿", ["#jianying"])).toBe("#jianying 列出我的剪映草稿");
    expect(withReferenceTokens("#jianying 列出我的剪映草稿", ["#jianying"])).toBe("#jianying 列出我的剪映草稿");
    expect(withReferenceTokens("列出我的剪映草稿", ["#jianying", "#novel", "#JIANYING"])).toBe("#jianying #novel 列出我的剪映草稿");
    expect(withReferenceTokens("列出我的剪映草稿", [])).toBe("列出我的剪映草稿");
    expect(withReferenceTokens("列出我的剪映草稿", undefined)).toBe("列出我的剪映草稿");
    expect(withReferenceTokens("列出我的剪映草稿", ["#jia"])).toBe("#jia 列出我的剪映草稿");
  });
});
