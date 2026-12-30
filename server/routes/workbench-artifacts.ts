// Read-only summaries for the Coding and Video workflow workbench homes. GET only; the auth gate in
// server/index.ts already runs before these handlers. Nothing is written and no file content is returned.
import { CODING_TASKS_ROUTE, VIDEO_WORKFLOW_PROJECTS_ROUTE } from "../../shared/workbench-artifacts.ts";
import { listCodingTasks, listVideoWorkflowProjects } from "../workbench-artifacts.ts";
import { PASS, type RouteHandler } from "./table.ts";

function message(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Could not read task workspaces.";
}

export function createWorkbenchArtifactRoutes(options: { dataDir: string }): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "GET") return PASS;
    if (path === CODING_TASKS_ROUTE) {
      try { return json(res, 200, { tasks: listCodingTasks(options.dataDir) }); }
      catch (error) { return json(res, 500, { error: message(error) }); }
    }
    if (path === VIDEO_WORKFLOW_PROJECTS_ROUTE) {
      try { return json(res, 200, { projects: listVideoWorkflowProjects(options.dataDir) }); }
      catch (error) { return json(res, 500, { error: message(error) }); }
    }
    return PASS;
  };
}
