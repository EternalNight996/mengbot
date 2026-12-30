import {
  AudioLines,
  BrainCircuit,
  Clapperboard,
  Cloud,
  Code2,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
  Puzzle,
  Sparkles,
  Store,
  UsersRound,
  Video,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import type { WorkspaceIconName } from "@/lib/workspace-entries";
import { MarketIcon } from "./MarketIcon";

// A Map, not a plain object: icon keys can come from a manifest, so values such as "__proto__" or
// "toString" must miss the whitelist instead of resolving to inherited properties and crashing.
const GLYPHS = new Map<WorkspaceIconName, ComponentType<{ size?: number }>>([
  ["mengbot", Sparkles],
  ["zap", Zap],
  ["layout-grid", LayoutGrid],
  ["audio-lines", AudioLines],
  ["store", Store],
  ["globe", Globe],
  ["workflow", Workflow],
  ["users-round", UsersRound],
  ["cloud", Cloud],
  ["market", MarketIcon],
  ["folder-open", FolderOpen],
  ["puzzle", Puzzle],
  ["brain", BrainCircuit],
  ["clapperboard", Clapperboard],
  ["code", Code2],
  ["file-text", FileText],
  ["mic", Mic],
  ["image", ImageIcon],
  ["video", Video],
  ["sparkles", Sparkles],
]);

/** One glyph for every workspace entry: built-in tools, pinned pages and manifest workbench icons alike. */
export function WorkspaceIcon({ name, size = 18 }: { name: WorkspaceIconName; size?: number }) {
  const Glyph: LucideIcon | ComponentType<{ size?: number }> = GLYPHS.get(name) ?? LayoutGrid;
  return <Glyph size={size} />;
}

/** The default MengBot workspace's mark: the official MengBot logo (the same artwork as the app icon). */
export function WorkspaceMark({ size = 26 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      data-workspace-mark="mengbot"
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-[8px]"
      style={{ width: size, height: size }}
    >
      <img src="/app-icon.svg" alt="" draggable={false} className="h-full w-full object-cover" />
    </span>
  );
}

/** The whole icon slot for a switcher row: the MengBot mark for the default workspace, a tinted glyph tile otherwise. */
export function WorkspaceTile({ icon, tone, size = 30, iconSize = 16, className }: {
  icon: WorkspaceIconName;
  tone?: string;
  size?: number;
  iconSize?: number;
  className?: string;
}) {
  if (icon === "mengbot-workspace") return <WorkspaceMark size={size} />;
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-[8px] ${tone ?? "bg-control text-ink-secondary"} ${className ?? ""}`}
      style={{ width: size, height: size }}
    >
      <WorkspaceIcon name={icon} size={iconSize} />
    </span>
  );
}