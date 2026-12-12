// server/runtime/chat-lending.ts
// chat.ts 的 lending 域小簇。
import { sharedComputersEnabled, DATA_DIR } from "../config.ts";
import { cfg, CLOUD_HOME, CLOUD_PERSONAL, store, HOSTED_WORKSPACE, sharedMembership, signInAllowList } from "./context.ts";
import { createLendingMemory, botMemoryFiles } from "../lending-memory.ts";
import { join } from "node:path";
import { threadStarters } from "./persons.ts";
import { cloudOwnerPerson } from "./chat-cloud.ts";
import { ensureWorkspace, TASK_WORKSPACES_DIR } from "../workspace.ts";
import { harnessSkillLinks } from "../skill/skill-task-links.ts";
import { createOwnHome } from "../own/own-home.ts";

export const lendingEnabled = () => sharedComputersEnabled(cfg) || CLOUD_HOME !== null || ownHome.here();

export const lendingMemory = CLOUD_PERSONAL ? createLendingMemory({
  file: join(DATA_DIR, "lending-memory.json"),
  files: (botId) => {
    const bot = store.bot(botId);
    // Only folders of conversations the owner opened: a guest's private folder reaches no owner turn.
    const ownerOpened = (threadId: string) => { const starter = threadStarters.get(threadId); return starter === undefined || cloudOwnerPerson(starter); };
    return botMemoryFiles(bot ? { id: bot.id, cwd: bot.cwd, tasks: store.tasks(bot.id).filter((task) => ownerOpened(task.threadId)) } : undefined,
      { workspace: ensureWorkspace, taskWorkspaces: TASK_WORKSPACES_DIR, skillLinks: harnessSkillLinks });
  },
  knownBots: () => store.bots.map((bot) => bot.id),
  log: (line) => console.warn(line),
}) : null;

export const ownHome = createOwnHome({ dataDir: DATA_DIR, facts: () => ({ managed: CLOUD_HOME !== null || HOSTED_WORKSPACE, shared: sharedMembership(), admins: signInAllowList().admins }) });
