import {
  AudioLines,
  Clapperboard,
  Cloud,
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
  ["clapperboard", Clapperboard],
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

/** The default MengBot workspace's mark: a soft blue tile with the product initial. */
export function WorkspaceMark({ size = 26 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      data-workspace-mark="mengbot"
      className="flex shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-sky-400 to-blue-600 font-bold leading-none text-white shadow-sm"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
    >
      M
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
