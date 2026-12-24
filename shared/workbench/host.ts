// What the host truthfully offers to workbenches. Every entry here mirrors something the assistant can already do:
// plain chat (always on) or a media tool that server/drivers/agents-catalog.ts mounts only when the matching provider is
// configured. There is deliberately no compositing / auto-editing / final-cut entry — the assistant has no such tool.
import {
  WORKBENCH_FORMAT_VERSION,
  WORKBENCH_PERMISSION_CHAT_CONTEXT,
  WORKBENCH_PERMISSION_CHAT_PREFILL,
  WORKBENCH_PROJECT_VIEW_LIST,
  type WorkbenchHostFacts,
} from "./contract.ts";
import type { OfficialWorkbenchCopyKey } from "./official.ts";

/** Plain assistant tool names as mounted by the built-in `agents` MCP server. */
export const WORKBENCH_TOOL_GENERATE_IMAGE = "mcp:agents:generate_image";
export const WORKBENCH_TOOL_GENERATE_VIDEO = "mcp:agents:generate_video";
export const WORKBENCH_TOOL_SEND_VOICE_NOTE = "mcp:agents:send_voice_note";

export interface WorkbenchHostCapability {
  id: string;
  /** `chat`: ordinary conversation, always available. `tool`: needs an assistant tool and its provider configured. */
  mode: "chat" | "tool";
  /** Assistant tools that back this capability; empty for chat-only capabilities. */
  tools: readonly string[];
  /** i18n key for the human-readable capability label. */
  labelKey: OfficialWorkbenchCopyKey;
}

/**
 * Capabilities a workbench may declare. Chat-only entries are always executable through the normal assistant; tool
 * entries are only executable in a session where the assistant actually exposes that tool (provider configured).
 */
export const WORKBENCH_HOST_CAPABILITIES: readonly WorkbenchHostCapability[] = [
  { id: "script.plan", mode: "chat", tools: [], labelKey: "workbench.capability.scriptPlan" },
  { id: "storyboard.plan", mode: "chat", tools: [], labelKey: "workbench.capability.storyboardPlan" },
  { id: "voice.note", mode: "tool", tools: [WORKBENCH_TOOL_SEND_VOICE_NOTE], labelKey: "workbench.capability.voiceNote" },
  { id: "image.generate", mode: "tool", tools: [WORKBENCH_TOOL_GENERATE_IMAGE], labelKey: "workbench.capability.imageGenerate" },
  { id: "video.generate", mode: "tool", tools: [WORKBENCH_TOOL_GENERATE_VIDEO], labelKey: "workbench.capability.videoGenerate" },
];

/** Assistant tools a manifest may reference, with the capability each one backs. */
export const WORKBENCH_HOST_TOOLS: readonly { selector: string; capabilityId: string }[] = [
  { selector: WORKBENCH_TOOL_SEND_VOICE_NOTE, capabilityId: "voice.note" },
  { selector: WORKBENCH_TOOL_GENERATE_IMAGE, capabilityId: "image.generate" },
  { selector: WORKBENCH_TOOL_GENERATE_VIDEO, capabilityId: "video.generate" },
];

export const WORKBENCH_HOST_PERMISSIONS: readonly string[] = [
  WORKBENCH_PERMISSION_CHAT_CONTEXT,
  WORKBENCH_PERMISSION_CHAT_PREFILL,
];

export const WORKBENCH_HOST_PROJECT_VIEWS: readonly string[] = [WORKBENCH_PROJECT_VIEW_LIST];

/** Icon keys the host can render; the UI maps each key to a bundled lucide glyph. */
export const WORKBENCH_HOST_ICONS: readonly string[] = [
  "clapperboard",
  "file-text",
  "mic",
  "image",
  "video",
  "sparkles",
  "users-round",
  "layout-grid",
];

/** Builds the host facts used by manifest validation for a given app version. */
export function workbenchHostFacts(appVersion: string): WorkbenchHostFacts {
  return {
    appVersion,
    capabilities: WORKBENCH_HOST_CAPABILITIES.map((capability) => capability.id),
    tools: WORKBENCH_HOST_TOOLS.map((tool) => tool.selector),
    permissions: [...WORKBENCH_HOST_PERMISSIONS],
    projectViews: [...WORKBENCH_HOST_PROJECT_VIEWS],
    icons: [...WORKBENCH_HOST_ICONS],
  };
}

export function findHostCapability(id: string): WorkbenchHostCapability | undefined {
  return WORKBENCH_HOST_CAPABILITIES.find((capability) => capability.id === id);
}

/** Short, language-neutral tool name for banners and prompts, e.g. `mcp:agents:generate_image` → `generate_image`. */
export function workbenchToolShortName(selector: string): string {
  const parts = selector.split(":");
  return parts[parts.length - 1] || selector;
}

/** Contract format version this host implements; re-exported for adapters. */
export const WORKBENCH_HOST_FORMAT_VERSION = WORKBENCH_FORMAT_VERSION;
