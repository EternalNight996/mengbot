// Static catalog for the Video workflow workbench home: templates, six-stage pipeline, pro apps and references.
// Existing video skills/connectors are referenced by name; the page never claims they are installed on its own.
import type { LocaleKey } from "@/locales";
import type { VideoWorkflowStageId } from "../../../shared/workbench-artifacts.ts";
import { JIMENG_CANVAS_CLI_PROMPT, JIMENG_NOVEL_CLI_PROMPT } from "../video-assembly/catalog";
import type { WorkbenchReferenceDefs } from "../workbench/use-workbench-composer";

export const VIDEO_WORKFLOW_REFERENCES: WorkbenchReferenceDefs = {
  jianying: { id: "jianying", kind: "plugin", token: "#jianying", nameKey: "videoAssembly.app.jianying.name", detailKey: "videoAssembly.ref.jianying.detail" },
  "mxai-creative": { id: "mxai-creative", kind: "skill", token: "/mxai-creative", nameKey: "videoWorkflow.ref.mxaiCreative", detailKey: "videoWorkflow.ref.mxaiCreative.detail" },
  mxapi: { id: "mxapi", kind: "skill", token: "/mxapi", nameKey: "videoWorkflow.ref.mxapi", detailKey: "videoWorkflow.ref.mxapi.detail" },
  "xyq-marketing-skill": { id: "xyq-marketing-skill", kind: "skill", token: "/xyq-marketing-skill", nameKey: "videoWorkflow.ref.xyqMarketing", detailKey: "videoWorkflow.ref.xyqMarketing.detail" },
  "xyq-short-drama-skill": { id: "xyq-short-drama-skill", kind: "skill", token: "/xyq-short-drama-skill", nameKey: "videoWorkflow.ref.xyqShortDrama", detailKey: "videoWorkflow.ref.xyqShortDrama.detail" },
};

export type VideoWorkflowTemplateId = "talking-head" | "marketing" | "short-drama" | "commentary" | "image-to-video";

export interface VideoWorkflowTemplate {
  id: VideoWorkflowTemplateId;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  inputKey: LocaleKey;
  outputKey: LocaleKey;
  /** Primary skill shown with an install-status badge on the template card. */
  skill: string;
  refs: readonly string[];
  prompt: string;
}

const OUTPUT_NOTE = "把产物写到任务工作区的 video-workflows/<project-slug>/ 下（brief.md、script.md、storyboard.md、assets/、voice/、subtitles.srt、draft/、export/），并在 project.json 写 { \"title\": \"…\", \"template\": \"<模板 id>\" }。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。";

export const VIDEO_WORKFLOW_TEMPLATES: readonly VideoWorkflowTemplate[] = [
  {
    id: "talking-head", nameKey: "videoWorkflow.template.talkingHead.name", descKey: "videoWorkflow.template.talkingHead.desc",
    inputKey: "videoWorkflow.template.talkingHead.input", outputKey: "videoWorkflow.template.talkingHead.output",
    skill: "mxai-creative", refs: ["mxai-creative", "jianying"],
    prompt: "我想做一条口播 / 知识解说视频。请按「选题→脚本分镜→角色与素材→配音字幕→剪辑装配→导出」推进；先问我受众、平台、时长与风格，再开始第一步。" + OUTPUT_NOTE.replace("<模板 id>", "talking-head"),
  },
  {
    id: "marketing", nameKey: "videoWorkflow.template.marketing.name", descKey: "videoWorkflow.template.marketing.desc",
    inputKey: "videoWorkflow.template.marketing.input", outputKey: "videoWorkflow.template.marketing.output",
    skill: "xyq-marketing-skill", refs: ["xyq-marketing-skill", "jianying"],
    prompt: "我想做一条产品营销短片。请按「选题定位→脚本分镜→素材→配音字幕→剪辑装配→导出」推进；先向我确认产品卖点、目标人群与投放平台，再开始第一步。" + OUTPUT_NOTE.replace("<模板 id>", "marketing"),
  },
  {
    id: "short-drama", nameKey: "videoWorkflow.template.shortDrama.name", descKey: "videoWorkflow.template.shortDrama.desc",
    inputKey: "videoWorkflow.template.shortDrama.input", outputKey: "videoWorkflow.template.shortDrama.output",
    skill: "xyq-short-drama-skill", refs: ["xyq-short-drama-skill"],
    prompt: "我想做一条 AI 短剧 / 漫剧。请按 /xyq-short-drama-skill 先定角色与世界观、写分镜表并准备一致的场景/角色素材，再生成镜头视频与成片；推进前先和我确认题材、集数或时长与画幅。" + OUTPUT_NOTE.replace("<模板 id>", "short-drama"),
  },
  {
    id: "commentary", nameKey: "videoWorkflow.template.commentary.name", descKey: "videoWorkflow.template.commentary.desc",
    inputKey: "videoWorkflow.template.commentary.input", outputKey: "videoWorkflow.template.commentary.output",
    skill: "mxai-creative", refs: ["mxai-creative", "jianying"],
    prompt: "我想做一条二创解说视频。开始前请先向我确认我拥有原视频的使用授权或来源合规；然后按「选题定位→解说文案与分镜→素材→配音字幕→粗剪→导出」推进。" + OUTPUT_NOTE.replace("<模板 id>", "commentary"),
  },
  {
    id: "image-to-video", nameKey: "videoWorkflow.template.imageToVideo.name", descKey: "videoWorkflow.template.imageToVideo.desc",
    inputKey: "videoWorkflow.template.imageToVideo.input", outputKey: "videoWorkflow.template.imageToVideo.output",
    skill: "mxapi", refs: ["mxapi"],
    prompt: "我想把图片做成视频。请按 /mxapi 的图生视频能力，按镜头写提示词、生成镜头视频，再按「脚本分镜→素材→配音字幕→剪辑装配→导出」推进；先请我提供图片并确认画幅与时长。" + OUTPUT_NOTE.replace("<模板 id>", "image-to-video"),
  },
];

export interface VideoWorkflowStage {
  id: VideoWorkflowStageId;
  nameKey: LocaleKey;
  hintKey: LocaleKey;
  prompt: string;
}

export const VIDEO_WORKFLOW_STAGES_UI: readonly VideoWorkflowStage[] = [
  { id: "topic", nameKey: "videoWorkflow.stage.topic.name", hintKey: "videoWorkflow.stage.topic.hint", prompt: "请先做选题定位：明确受众、发布平台、目标时长、风格与核心看点，给出 3 个选题角度让我选。把结论写入 video-workflows/<project-slug>/brief.md。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。" },
  { id: "script", nameKey: "videoWorkflow.stage.script.name", hintKey: "videoWorkflow.stage.script.hint", prompt: "请根据已确认的选题写脚本与分镜：输出脚本、镜号表（景别/画面/台词/时长/字幕）与画面提示词，写入 video-workflows/<project-slug>/script.md 与 storyboard.md。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。" },
  { id: "assets", nameKey: "videoWorkflow.stage.assets.name", hintKey: "videoWorkflow.stage.assets.hint", prompt: "请按分镜准备角色与素材：先确定角色、场景、道具设定与一致性要求，再生成或收集每个镜头所需的图片/视频/音频，按镜头编号放入 video-workflows/<project-slug>/assets/。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。" },
  { id: "voice", nameKey: "videoWorkflow.stage.voice.name", hintKey: "videoWorkflow.stage.voice.hint", prompt: "请为脚本生成配音与字幕：选择合适的音色与语速，配音放入 video-workflows/<project-slug>/voice/，字幕保存为 subtitles.srt（或 .vtt）。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。" },
  { id: "assembly", nameKey: "videoWorkflow.stage.assembly.name", hintKey: "videoWorkflow.stage.assembly.hint", prompt: "请按分镜把素材剪辑装配成片：拼接、配乐、转场与字幕，产出放到 video-workflows/<project-slug>/draft/ 或 assembly.md；如果使用剪映，请先复制草稿再修改，不要动我的原草稿。如所需技能或连接器未安装或未启用，请先引导我完成安装与验证。" },
  { id: "export", nameKey: "videoWorkflow.stage.export.name", hintKey: "videoWorkflow.stage.export.hint", prompt: "请导出成片并交付：说明导出规格（9:16 或 16:9、分辨率、码率），把成片放入 video-workflows/<project-slug>/export/，并在 delivery.md 写清文件清单与待确认项。" },
];

export interface VideoWorkflowApp {
  id: string;
  nameKey: LocaleKey;
  descKey: LocaleKey;
  tagKey?: LocaleKey;
  glyph: string;
  glyphBackground: string;
  glyphColor: string;
  refs: readonly string[];
  prompt?: string;
  promptKey?: LocaleKey;
}

export const VIDEO_WORKFLOW_APPS: readonly VideoWorkflowApp[] = [
  {
    id: "jianying", nameKey: "videoAssembly.app.jianying.name", descKey: "videoAssembly.app.jianying.desc", tagKey: "videoAssembly.app.jianying.tag",
    glyph: "剪", glyphBackground: "#000000", glyphColor: "#ffffff", refs: ["jianying"], promptKey: "videoWorkflow.app.jianying.prompt",
  },
  {
    id: "canvas-cli", nameKey: "videoAssembly.app.canvas.name", descKey: "videoAssembly.app.canvas.desc", tagKey: "videoAssembly.app.cli.tag",
    glyph: "画", glyphBackground: "#2b1f4d", glyphColor: "#c4b5fd", refs: [], prompt: JIMENG_CANVAS_CLI_PROMPT,
  },
  {
    id: "novel-cli", nameKey: "videoAssembly.app.novel.name", descKey: "videoAssembly.app.novel.desc", tagKey: "videoAssembly.app.cli.tag",
    glyph: "剧", glyphBackground: "#2b1f4d", glyphColor: "#c4b5fd", refs: [], prompt: JIMENG_NOVEL_CLI_PROMPT,
  },
];

/** Prompt prefilled when a template's skill is not enabled for the current assistant. */
export function skillInstallPrompt(skillName: string): string {
  return "请帮我检查并安装「" + skillName + "」技能：先在技能库/市场查找并安装；如果找到同名技能请阅读它的 SKILL.md，并引导我完成登录授权与可用性验证；如果暂时找不到，请告诉我可用的替代方案。";
}
