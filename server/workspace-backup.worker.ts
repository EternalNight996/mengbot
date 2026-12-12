import { parentPort, workerData } from "node:worker_threads";
import { createWorkspaceBackupSnapshot, type CreateWorkspaceBackupOptions } from "./workspace/workspace-backup.ts";

const { dataDir, options, jobId } = workerData as { dataDir: string; options: CreateWorkspaceBackupOptions; jobId: string };
try {
  // Progress first, then the result. Never send the password or options back.
  const result = await createWorkspaceBackupSnapshot(dataDir, options, jobId, (done, total, bytes) => {
    parentPort!.postMessage({ progress: { done, total, bytes } });
  });
  parentPort!.postMessage({ result });
} catch (error) {
  parentPort!.postMessage({ error: error instanceof Error ? error.message : "The workspace backup could not finish." });
}
