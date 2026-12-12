// server/runtime/memory.ts
// 记忆与团队记忆的读写入口。
import { TeamMemory } from "../team/team-memory.ts";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { createTeamMemoryRequests } from "../team/team-memory-requests.ts";
import { store } from "./context.ts";
import { sectionContextKey } from "../section-context.ts";
import { appendDecision } from "../decision-log.ts";

export const teamMemory = new TeamMemory(join(DATA_DIR, "team-memory.json"));

export const teamMemoryRequests = createTeamMemoryRequests({ teamMemory, store, sectionKey: sectionContextKey, decide: (row) => appendDecision(DATA_DIR, row) });
