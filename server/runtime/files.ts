// server/runtime/files.ts
// 文件根目录、屏幕帧、能力声明等小工具。
import { store } from "./context.ts";
import { screenFrameHash, settledFrameIsNews } from "../screen/screen-frame-gate.ts";
import { type Frame, screenPollers } from "./pollers.ts";
import { turnResourceOwners, phoneSecretSubmissions } from "./chat.ts";
import { messageFileRoots } from "../message/message-file.ts";
import { workspaceDir } from "../workspace.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";

export const settledScreenHashes = new Map<string, string>();

export function shownScreenHash(threadId: string): string | undefined {
  const known = settledScreenHashes.get(threadId);
  if (known) return known;
  const shown = store.messagesFor(threadId).findLast((m) => m.kind === "screen" && Boolean(m.png));
  return shown?.png ? screenFrameHash(shown.png) : undefined;
}

export async function finalScreenFrame(_botId: string, threadId: string): Promise<Frame | null> {
  const entry = screenPollers.get(threadId);
  const owner = turnResourceOwners.get(threadId);
  if (!entry) return null;
  if (entry.timer) clearInterval(entry.timer);
  screenPollers.delete(threadId);
  if (!entry.touched) return null;
  await entry.capture(true);
  if (!owner || turnResourceOwners.get(threadId)?.generation !== owner.generation ||
      !store.taskByThread(_botId, threadId)) return null;
  const frame = entry.last;
  if (!frame || !settledFrameIsNews(shownScreenHash(threadId), frame.png)) return null;
  settledScreenHashes.set(threadId, screenFrameHash(frame.png));
  return frame;
}

export function messageFileRootsForThread(senderId: string, threadId: string): string[] {
  const directBot = store.botByThread(threadId);
  const group = directBot ? undefined : store.groupByThread(threadId);
  let pinnedCwd: string | null | undefined;
  let configuredCwd: string | undefined;
  if (directBot) {
    pinnedCwd = store.taskByThread(directBot.id, threadId)?.cwd;
    configuredCwd = directBot.cwd;
  } else if (group) {
    const task = store.groupTaskByThread(group.id, threadId);
    pinnedCwd = task ? task.pinnedCwd : group.threadId === threadId ? group.pinnedCwd : undefined;
    configuredCwd = group.cwd;
  }
  return messageFileRoots({
    senderWorkspace: workspaceDir(senderId),
    attachments: ATTACHMENTS_DIR,
    pinnedCwd,
    configuredCwd,
  });
}

export function claimPhoneSecretBotDeletion(botId: string): (() => void) | null {
  const scopes = [
    { botId },
    ...store.groups
      .filter((group) => group.memberIds.includes(botId))
      .map((group) => ({ groupId: group.id })),
  ];
  const releases: Array<() => void> = [];
  for (const scope of scopes) {
    const release = phoneSecretSubmissions.claimMutation(scope);
    if (!release) {
      for (const undo of releases.reverse()) undo();
      return null;
    }
    releases.push(release);
  }
  return () => {
    for (const release of releases.reverse()) release();
  };
}
