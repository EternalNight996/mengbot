// Pure helpers for the local community workbench editor. No React, no persistence: the host drafts API is the truth.
import { parseSemver, WORKBENCH_FORMAT, WORKBENCH_FORMAT_VERSION_COMMUNITY, type WorkbenchPackage } from "../../shared/workbench/index.ts";

/** A new local v2 community draft. The author name is supplied by the person; host validation still runs on save. */
export function newCommunityWorkbench(authorName: string): WorkbenchPackage {
  const name = authorName.trim().slice(0, 40);
  return {
    format: WORKBENCH_FORMAT, formatVersion: WORKBENCH_FORMAT_VERSION_COMMUNITY, id: "my-workbench",
    name: "我的工作台", tagline: "我自己的工作流程", icon: "file-text", version: "1.0.0", host: ">=0.1.36 <1.0.0",
    source: { kind: "community" }, author: { name }, permissions: ["chat.prefill"], capabilities: ["script.plan"], tools: [],
    home: { hero: { title: "我的工作台", subtitle: "从这里开始" }, quickGroups: [{ id: "start", title: "开始", tasks: [{ id: "first-task", title: "第一个任务", description: "描述这个任务卡", prompt: "请在这里写清楚要交给助手做什么。", tools: [] }] }], experts: [{ id: "assistant", name: "助手", title: "协作角色", description: "这个角色的职责", instructions: "你是严谨、务实的协作助手。" }] },
  };
}

/** Next patch version, e.g. 1.0.0 -> 1.0.1. Returns undefined for a non-semver input. */
export function nextWorkbenchVersion(version: string): string | undefined {
  const parsed = parseSemver(version); if (!parsed) return undefined;
  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
}

/** Pretty export for copying/sharing; the JSON is data only and never includes secrets. */
export function exportWorkbenchJson(manifest: WorkbenchPackage): string {
  return JSON.stringify(manifest, null, 2) + "\n";
}

/** Field element ids the editor uses to focus the first reported issue. Unknown paths fall back to the summary. */
export function workbenchIssueField(path: string): "basic" | "hero" | "groups" | "experts" | "permissions" | "summary" {
  if (path === "id" || path === "name" || path === "tagline" || path === "icon" || path === "version" || path === "host" || path === "author" || path.startsWith("author.")) return "basic";
  if (path.startsWith("home.hero")) return "hero";
  if (path.startsWith("home.quickGroups")) return "groups";
  if (path.startsWith("home.experts")) return "experts";
  if (path.startsWith("permissions") || path.startsWith("capabilities") || path.startsWith("tools") || path === "projectView") return "permissions";
  return "summary";
}
