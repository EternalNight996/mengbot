// Built-in official workbench packages. They are plain manifests: the host registers them through exactly the same
// validate/register path as any other workbench. Visible copy is addressed by i18n key so the UI can resolve it in the
// active locale; this module itself stays free of React and of the i18n runtime.
import { WORKBENCH_FORMAT, WORKBENCH_FORMAT_VERSION } from "./contract.ts";
import {
  WORKBENCH_TOOL_GENERATE_IMAGE,
  WORKBENCH_TOOL_GENERATE_VIDEO,
  WORKBENCH_TOOL_SEND_VOICE_NOTE,
} from "./host.ts";

export const WORKBENCH_COPY_PREFIX = "workbench.official.shortVideo";

function copyKeys<const T extends readonly string[]>(keys: T): T {
  return keys;
}

/** Every i18n key the official short-video workbench manifest reads. */
export const OFFICIAL_WORKBENCH_COPY_KEYS = copyKeys([
  "name",
  "tagline",
  "heroTitle",
  "heroSubtitle",
  "group.plan.title",
  "group.plan.description",
  "group.generate.title",
  "group.generate.description",
  "task.script.title",
  "task.script.description",
  "task.script.prompt",
  "task.storyboard.title",
  "task.storyboard.description",
  "task.storyboard.prompt",
  "task.voiceover.title",
  "task.voiceover.description",
  "task.voiceover.prompt",
  "task.shotImage.title",
  "task.shotImage.description",
  "task.shotImage.prompt",
  "task.shotVideo.title",
  "task.shotVideo.description",
  "task.shotVideo.prompt",
  "expert.director.name",
  "expert.director.title",
  "expert.director.description",
  "expert.director.instructions",
  "expert.storyboardArtist.name",
  "expert.storyboardArtist.title",
  "expert.storyboardArtist.description",
  "expert.storyboardArtist.instructions",
  "expert.voiceDirector.name",
  "expert.voiceDirector.title",
  "expert.voiceDirector.description",
  "expert.voiceDirector.instructions",
] as const);

/** i18n keys for host capability labels (UI chrome, not part of a manifest). */
export const CAPABILITY_LABEL_KEYS = copyKeys([
  "workbench.capability.scriptPlan",
  "workbench.capability.storyboardPlan",
  "workbench.capability.voiceNote",
  "workbench.capability.imageGenerate",
  "workbench.capability.videoGenerate",
] as const);

/** i18n keys for the visible chat-context envelope (role, tool scope and boundary lines). */
export const ENVELOPE_COPY_KEYS = copyKeys([
  "workbench.envelope.title",
  "workbench.envelope.role",
  "workbench.envelope.task",
  "workbench.envelope.instructions",
  "workbench.envelope.tools",
  "workbench.envelope.noTools",
  "workbench.envelope.boundary",
] as const);

export type OfficialWorkbenchCopyKey =
  | (typeof OFFICIAL_WORKBENCH_COPY_KEYS)[number]
  | (typeof CAPABILITY_LABEL_KEYS)[number]
  | (typeof ENVELOPE_COPY_KEYS)[number];

/** Resolves a copy key to visible text (the app passes `t`, tests pass an identity or fake map). */
export type WorkbenchCopyTranslator = (key: OfficialWorkbenchCopyKey) => string;

/** Id of the first official workbench. */
export const SHORT_VIDEO_WORKBENCH_ID = "official-short-video";

/**
 * Builds the official workbench manifests. Each returned value is still untrusted input: the registry validates it
 * before it can be listed or entered.
 */
export function createOfficialWorkbenchPackages(translate: WorkbenchCopyTranslator): unknown[] {
  const c = (key: string) => translate(`workbench.official.shortVideo.${key}` as OfficialWorkbenchCopyKey);
  const shortVideo = {
    format: WORKBENCH_FORMAT,
    formatVersion: WORKBENCH_FORMAT_VERSION,
    id: SHORT_VIDEO_WORKBENCH_ID,
    name: c("name"),
    tagline: c("tagline"),
    icon: "clapperboard",
    version: "1.0.0",
    host: ">=0.1.36 <1.0.0",
    source: { kind: "official" },
    permissions: ["chat.context", "chat.prefill"],
    // Only capabilities the assistant can really execute: text planning in chat, plus three media tools.
    // No auto-compositing, timeline merge or final-cut capability is declared, because no such tool exists.
    capabilities: ["script.plan", "storyboard.plan", "voice.note", "image.generate", "video.generate"],
    tools: [WORKBENCH_TOOL_SEND_VOICE_NOTE, WORKBENCH_TOOL_GENERATE_IMAGE, WORKBENCH_TOOL_GENERATE_VIDEO],
    projectView: "project.list",
    home: {
      hero: { title: c("heroTitle"), subtitle: c("heroSubtitle") },
      quickGroups: [
        {
          id: "plan",
          title: c("group.plan.title"),
          description: c("group.plan.description"),
          icon: "file-text",
          tasks: [
            {
              id: "script",
              title: c("task.script.title"),
              description: c("task.script.description"),
              prompt: c("task.script.prompt"),
              roleId: "director",
              tools: [],
            },
            {
              id: "storyboard",
              title: c("task.storyboard.title"),
              description: c("task.storyboard.description"),
              prompt: c("task.storyboard.prompt"),
              roleId: "storyboard-artist",
              tools: [],
            },
          ],
        },
        {
          id: "generate",
          title: c("group.generate.title"),
          description: c("group.generate.description"),
          icon: "sparkles",
          tasks: [
            {
              id: "voiceover",
              title: c("task.voiceover.title"),
              description: c("task.voiceover.description"),
              prompt: c("task.voiceover.prompt"),
              roleId: "voice-director",
              tools: [WORKBENCH_TOOL_SEND_VOICE_NOTE],
            },
            {
              id: "shot-image",
              title: c("task.shotImage.title"),
              description: c("task.shotImage.description"),
              prompt: c("task.shotImage.prompt"),
              roleId: "storyboard-artist",
              tools: [WORKBENCH_TOOL_GENERATE_IMAGE],
            },
            {
              id: "shot-video",
              title: c("task.shotVideo.title"),
              description: c("task.shotVideo.description"),
              prompt: c("task.shotVideo.prompt"),
              roleId: "director",
              tools: [WORKBENCH_TOOL_GENERATE_VIDEO],
            },
          ],
        },
      ],
      experts: [
        {
          id: "director",
          name: c("expert.director.name"),
          title: c("expert.director.title"),
          description: c("expert.director.description"),
          instructions: c("expert.director.instructions"),
        },
        {
          id: "storyboard-artist",
          name: c("expert.storyboardArtist.name"),
          title: c("expert.storyboardArtist.title"),
          description: c("expert.storyboardArtist.description"),
          instructions: c("expert.storyboardArtist.instructions"),
        },
        {
          id: "voice-director",
          name: c("expert.voiceDirector.name"),
          title: c("expert.voiceDirector.title"),
          description: c("expert.voiceDirector.description"),
          instructions: c("expert.voiceDirector.instructions"),
        },
      ],
    },
  };
  return [shortVideo];
}

/** All i18n keys the official manifests and their UI vocabulary depend on. */
export function officialWorkbenchCopyKeys(): OfficialWorkbenchCopyKey[] {
  return [
    ...OFFICIAL_WORKBENCH_COPY_KEYS.map((key) => `workbench.official.shortVideo.${key}` as OfficialWorkbenchCopyKey),
    ...CAPABILITY_LABEL_KEYS,
    ...ENVELOPE_COPY_KEYS,
  ];
}
