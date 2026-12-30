// Static catalog for the video assembly workbench home. Labels are locale keys; only tools with
// `available: true` open a real local workflow. Everything else explains that it belongs to phase 2.
import type { LocaleKey } from "@/locales";

export type VideoToolId = "extract" | "burn" | "understand";
export type VideoSceneCategory = "understand" | "create" | "optimize" | "distribute";
export type VideoCategoryId = "recommended" | VideoSceneCategory;

export interface VideoCategory { id: VideoCategoryId; labelKey: LocaleKey; }

export const VIDEO_CATEGORIES: readonly VideoCategory[] = [
  { id: "recommended", labelKey: "videoAssembly.cat.recommended" },
  { id: "understand", labelKey: "videoAssembly.cat.understand" },
  { id: "create", labelKey: "videoAssembly.cat.create" },
  { id: "optimize", labelKey: "videoAssembly.cat.optimize" },
  { id: "distribute", labelKey: "videoAssembly.cat.distribute" },
];

export interface VideoScene {
  id: string;
  labelKey: LocaleKey;
  titleKey: LocaleKey;
  /** CSS background for the poster panel. */
  gradient: string;
  categories: readonly VideoSceneCategory[];
  /** Shown under 推荐 (the six posters from the approved design). */
  featured?: boolean;
}

export const VIDEO_SCENES: readonly VideoScene[] = [
  { id: "motion", labelKey: "videoAssembly.scene.motion.label", titleKey: "videoAssembly.scene.motion.title", gradient: "linear-gradient(135deg,#4facfe,#1d6fd8)", categories: ["create"], featured: true },
  { id: "desensitize", labelKey: "videoAssembly.scene.desensitize.label", titleKey: "videoAssembly.scene.desensitize.title", gradient: "linear-gradient(135deg,#f6b37a,#e06b6b)", categories: ["optimize"], featured: true },
  { id: "assemble", labelKey: "videoAssembly.scene.assemble.label", titleKey: "videoAssembly.scene.assemble.title", gradient: "linear-gradient(135deg,#2c7f9e,#7ed6c4)", categories: ["create"], featured: true },
  { id: "upscale", labelKey: "videoAssembly.scene.upscale.label", titleKey: "videoAssembly.scene.upscale.title", gradient: "linear-gradient(135deg,#d98b53,#5a7d4e)", categories: ["optimize"], featured: true },
  { id: "short-drama", labelKey: "videoAssembly.scene.shortDrama.label", titleKey: "videoAssembly.scene.shortDrama.title", gradient: "linear-gradient(135deg,#6d5b8a,#302b45)", categories: ["create"], featured: true },
  { id: "multilingual", labelKey: "videoAssembly.scene.multilingual.label", titleKey: "videoAssembly.scene.multilingual.title", gradient: "linear-gradient(135deg,#3a5b7a,#1e2a3a)", categories: ["optimize"], featured: true },
  { id: "storyboard", labelKey: "videoAssembly.scene.storyboard.label", titleKey: "videoAssembly.scene.storyboard.title", gradient: "linear-gradient(135deg,#2c7f9e,#1e4d6b)", categories: ["understand"] },
  { id: "qa", labelKey: "videoAssembly.scene.qa.label", titleKey: "videoAssembly.scene.qa.title", gradient: "linear-gradient(135deg,#4b6cb7,#182848)", categories: ["understand"] },
  { id: "clips", labelKey: "videoAssembly.scene.clips.label", titleKey: "videoAssembly.scene.clips.title", gradient: "linear-gradient(135deg,#8a5a6d,#3a2233)", categories: ["distribute"] },
  { id: "distribute", labelKey: "videoAssembly.scene.distribute.label", titleKey: "videoAssembly.scene.distribute.title", gradient: "linear-gradient(135deg,#3a5b7a,#1e2a3a)", categories: ["distribute"] },
];

export function scenesForCategory(category: VideoCategoryId): readonly VideoScene[] {
  if (category === "recommended") return VIDEO_SCENES.filter((scene) => scene.featured === true);
  return VIDEO_SCENES.filter((scene) => scene.categories.includes(category));
}

export type VideoToolIcon = "eraser" | "captions" | "sparkles" | "type" | "eye" | "image";

export interface VideoToolCard {
  id: string;
  labelKey: LocaleKey;
  descKey: LocaleKey;
  icon: VideoToolIcon;
  /** Present only for tools this phase can really run. */
  tool?: VideoToolId;
  available: boolean;
}

export const VIDEO_TOOL_CARDS: readonly VideoToolCard[] = [
  { id: "erase", labelKey: "videoAssembly.tool.erase.name", descKey: "videoAssembly.tool.erase.desc", icon: "eraser", available: false },
  { id: "extract", labelKey: "videoAssembly.tool.extract.name", descKey: "videoAssembly.tool.extract.desc", icon: "captions", tool: "extract", available: true },
  { id: "enhance", labelKey: "videoAssembly.tool.enhance.name", descKey: "videoAssembly.tool.enhance.desc", icon: "sparkles", available: false },
  { id: "burn", labelKey: "videoAssembly.tool.burn.name", descKey: "videoAssembly.tool.burn.desc", icon: "type", tool: "burn", available: true },
  { id: "understand", labelKey: "videoAssembly.tool.understand.name", descKey: "videoAssembly.tool.understand.desc", icon: "eye", tool: "understand", available: true },
  { id: "background", labelKey: "videoAssembly.tool.background.name", descKey: "videoAssembly.tool.background.desc", icon: "image", available: false },
];

export interface VideoToolMeta {
  id: VideoToolId;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  hintKey: LocaleKey;
  runKey: LocaleKey;
}

export const VIDEO_TOOL_META: Record<VideoToolId, VideoToolMeta> = {
  extract: { id: "extract", nameKey: "videoAssembly.tool.extract.name", descKey: "videoAssembly.tool.extract.desc", hintKey: "videoAssembly.panel.extract.hint", runKey: "videoAssembly.panel.extract.run" },
  burn: { id: "burn", nameKey: "videoAssembly.tool.burn.name", descKey: "videoAssembly.tool.burn.desc", hintKey: "videoAssembly.panel.burn.hint", runKey: "videoAssembly.panel.burn.run" },
  understand: { id: "understand", nameKey: "videoAssembly.tool.understand.name", descKey: "videoAssembly.tool.understand.desc", hintKey: "videoAssembly.panel.understand.hint", runKey: "videoAssembly.panel.understand.run" },
};

export function toolForJobKind(kind: string): VideoToolId {
  if (kind === "burn-subtitles") return "burn";
  if (kind === "understand") return "understand";
  return "extract";
}

/** The install/use prompt for Canva CLI (即梦全能画布 CLI) — sent to the assistant only after the person presses Send. */
export const JIMENG_CANVAS_CLI_PROMPT = [
  "请帮我安装即梦 CLI 与配套 Skill，根据当前系统执行对应命令：",
  "",
  "macOS / Linux: curl -fsSL https://jimeng.jianying.com/canvas-cli/install.sh | bash",
  "Windows PowerShell: irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex",
  "Windows CMD: curl.exe -fsSLO https://jimeng.jianying.com/canvas-cli/install.bat && install.bat",
  "",
  "安装后请阅读 Skill，引导我完成可用性验证、登录和授权。",
].join("\n");

/** The install/use prompt for the Jimeng short-drama CLI & Skill. */
export const JIMENG_NOVEL_CLI_PROMPT = [
  "请帮我安装即梦短剧 CLI & Skill，执行以下命令：",
  "",
  "curl -s https://jimeng.jianying.com/novel-cli | bash",
  "",
  "安装完成后，请进一步阅读CLI Skill，并引导我完成CLI的可用性验证和登录授权。",
].join("\n");

export type VideoAppAction =
  | { kind: "jianying" }
  | { kind: "embedded-web"; url: string }
  | { kind: "skill"; prompt: string }
  | { kind: "phase2"; noticeKey: LocaleKey };

/** The Jimeng AI workbench, shown inside the app (Electron webview; the site forbids ordinary iframes). */
export const JIMENG_WORKBENCH_URL = "https://jimeng.jianying.com/ai-tool/home";

export interface VideoAppCard {
  id: string;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  tagKey?: LocaleKey;
  stateKey: LocaleKey;
  glyph: string;
  /** Inline colours for the square logo slot (official logos are not bundled in phase 1). */
  glyphBackground: string;
  glyphColor: string;
  /** `skill` paints the badge violet, matching the skill reference chip in the composer. */
  tagTone?: "skill";
  action: VideoAppAction;
}

export const VIDEO_APP_CARDS: readonly VideoAppCard[] = [
  {
    id: "jianying", nameKey: "videoAssembly.app.jianying.name", descKey: "videoAssembly.app.jianying.desc",
    tagKey: "videoAssembly.app.jianying.tag", stateKey: "videoAssembly.app.jianying.state",
    glyph: "剪", glyphBackground: "#000000", glyphColor: "#ffffff",
    action: { kind: "jianying" },
  },
  {
    id: "jimeng-workbench", nameKey: "videoAssembly.app.jimengWorkbench.name", descKey: "videoAssembly.app.jimengWorkbench.desc",
    tagKey: "videoAssembly.app.jimengWorkbench.tag", stateKey: "videoAssembly.app.jimengWorkbench.state",
    glyph: "梦", glyphBackground: "#123a4a", glyphColor: "#5eead4",
    action: { kind: "embedded-web", url: JIMENG_WORKBENCH_URL },
  },
  {
    id: "canvas-cli", nameKey: "videoAssembly.app.canvas.name", descKey: "videoAssembly.app.canvas.desc",
    tagKey: "videoAssembly.app.cli.tag", stateKey: "videoAssembly.app.cli.state", tagTone: "skill",
    glyph: "画", glyphBackground: "#2b1f4d", glyphColor: "#c4b5fd",
    action: { kind: "skill", prompt: JIMENG_CANVAS_CLI_PROMPT },
  },
  {
    id: "novel-cli", nameKey: "videoAssembly.app.novel.name", descKey: "videoAssembly.app.novel.desc",
    tagKey: "videoAssembly.app.cli.tag", stateKey: "videoAssembly.app.cli.state", tagTone: "skill",
    glyph: "剧", glyphBackground: "#2b1f4d", glyphColor: "#c4b5fd",
    action: { kind: "skill", prompt: JIMENG_NOVEL_CLI_PROMPT },
  },
  {
    id: "chatcut", nameKey: "videoAssembly.app.chatcut.name", descKey: "videoAssembly.app.chatcut.desc",
    stateKey: "videoAssembly.app.chatcut.state",
    glyph: "▶", glyphBackground: "#20242c", glyphColor: "#c9d1dc",
    action: { kind: "phase2", noticeKey: "videoAssembly.notice.chatcut" },
  },
  {
    id: "xiaoyunque", nameKey: "videoAssembly.app.xiaoyunque.name", descKey: "videoAssembly.app.xiaoyunque.desc",
    stateKey: "videoAssembly.app.xiaoyunque.state",
    glyph: "雀", glyphBackground: "#2a1d12", glyphColor: "#ffb45c",
    action: { kind: "phase2", noticeKey: "videoAssembly.notice.xiaoyunque" },
  },
];
