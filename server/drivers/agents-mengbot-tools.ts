// MengBot's own tools beyond the shared catalog: the unread notifications, and the pictures and videos the person
// switched on. The catalog shows them only to a bot that may use them; the internal routes refuse every other bot
// regardless. The guidance lives in their results, so the descriptions that ride every turn stay short.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";
import { agentToolAnnotations } from "../agent-tool-policy.ts";

export const MENGBOT_TOOL_NAMES: ReadonlySet<string> = new Set(["list_unread_notifications", "mark_notifications_read"]);

/** The media tools: run by the harness, which holds the credentials and writes the attachment. */
export const MEDIA_TOOL_NAMES: ReadonlySet<string> = new Set(["generate_image", "generate_video"]);

const MEDIA_PROMPT_MAX_CHARS = 2_000;
/** The only address a generated attachment may come from: the harness composes it, so anything else is a bug. */
const ATTACHMENT_URL = /^\/api\/attachments\/[A-Za-z0-9._-]{1,200}$/;

export async function callMengBotTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  if (MEDIA_TOOL_NAMES.has(name)) return callMediaTool(name, args, context);
  const { ok, body } = name === "list_unread_notifications"
    ? await context.client.apiResponse("/api/internal/notifications")
    : await context.client.apiResponse("/api/internal/notifications/read", { method: "POST", body: JSON.stringify({ ids: args.ids }) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "That could not be done."), isError: true };
}

function megabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  return bytes < 1024 * 1024 ? " (" + (bytes / 1024).toFixed(0) + " KB)" : " (" + (bytes / (1024 * 1024)).toFixed(1) + " MB)";
}

/** One line the model copies into its reply, so the made file shows inside the answer as well as in the turn. */
function attachmentLine(url: string, kind: "image" | "video"): string {
  return kind === "image" ? "![generated picture](" + url + ")" : "[generated clip](" + url + ")";
}

/** generate_image and generate_video: the harness makes the file, this hands back the one line that shows it. */
export async function callMediaTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const kind: "image" | "video" = name === "generate_video" ? "video" : "image";
  const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
  if (!prompt) {
    const what = kind === "video" ? "clip shows" : "picture shows";
    return { text: name + " needs prompt: what the " + what + ", in plain words.", isError: true };
  }
  if (prompt.length > MEDIA_PROMPT_MAX_CHARS) {
    return { text: name + " is limited to " + MEDIA_PROMPT_MAX_CHARS + " characters; shorten the prompt.", isError: true };
  }
  const request: Json = { kind, prompt };
  if (kind === "image" && typeof args.size === "string" && args.size.trim()) request.size = args.size.trim();
  if (kind === "video" && typeof args.duration === "number" && Number.isFinite(args.duration)) request.durationSeconds = Math.trunc(args.duration);
  if (kind === "video" && typeof args.ratio === "string" && args.ratio.trim()) request.ratio = args.ratio.trim();

  const { ok, body } = await context.client.apiResponse("/api/internal/generate-media", {
    method: "POST",
    body: JSON.stringify(request),
  });
  if (!ok || body.ok !== true) {
    return { text: String(body.error ?? "That could not be made."), isError: true };
  }
  const attachment = body.attachment !== null && typeof body.attachment === "object" ? body.attachment as Json : {};
  const url = typeof attachment.url === "string" ? attachment.url : "";
  const mime = typeof attachment.mime === "string" ? attachment.mime : "";
  const bytes = typeof attachment.bytes === "number" ? attachment.bytes : 0;
  if (!ATTACHMENT_URL.test(url)) {
    return { text: "It was made, but this conversation got no file to show for it. Say so plainly rather than describing a picture or clip in words.", isError: true };
  }
  const what = kind === "video" ? "clip" : "picture";
  return {
    text: "Made the " + what + " (" + (mime || "unknown type") + ")" + megabytes(bytes)
      + ". It is saved in this conversation and attached to this turn, and the person sees it in the chat. Tell them in one short line what you made, then put this on its own line of your reply exactly as written: "
      + attachmentLine(url, kind),
  };
}

export const MENGBOT_TOOL_DEFINITIONS = [
  {
    name: "list_unread_notifications",
    description: "The person's unread notifications, newest first, when they ask what they missed or to tidy them up.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "mark_notifications_read",
    description: "Mark finished-work notifications read, by id from list_unread_notifications. Anything that needs the person stays unread.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { ids: { type: "array", maxItems: 40, items: { type: "string" } } },
      required: ["ids"],
    },
  },
].map((tool) => {
  const annotations = agentToolAnnotations(tool.name);
  return annotations ? { ...tool, annotations } : tool;
});
