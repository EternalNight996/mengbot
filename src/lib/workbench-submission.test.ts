import { describe, expect, it } from "vitest";
import { newCommunityWorkbench } from "./workbench-editor.ts";
import { buildWorkbenchSubmission, workbenchSubmissionState } from "./workbench-submission.ts";
describe("workbench submission payload", () => {
  const manifest = newCommunityWorkbench("张三");
  it("builds a workbench item with defaults from the manifest and required marketplace detail", () => {
    const built = buildWorkbenchSubmission(manifest, { category: "内容创作", tags: ["封面", " 封面 ", ""], detail: "这是我的详细说明" });
    expect(built).toMatchObject({ ok: true, item: { kind: "workbench", title: "我的工作台", summary: "我自己的工作流程", category: "内容创作", tags: ["封面"], body: "这是我的详细说明", manifest } });
  });
  it("lists missing or oversized marketplace fields before sending", () => {
    expect(buildWorkbenchSubmission(manifest, { category: "", tags: ["x".repeat(25)], detail: " " })).toMatchObject({ ok: false, fields: ["summary".length ? "category" : "category", "detail", "tags"] });
  });
  it("maps review states without claiming approval on unknown input", () => {
    expect(workbenchSubmissionState(null)).toEqual({ label: "unknown" });
    expect(workbenchSubmissionState({ status: "pending_review" })).toEqual({ label: "pending" });
    expect(workbenchSubmissionState({ status: "approved", added: { version: "1.0.1" } })).toEqual({ label: "approved", version: "1.0.1" });
    expect(workbenchSubmissionState({ status: "rejected", rejectReason: "说明不完整" })).toEqual({ label: "rejected", reason: "说明不完整" });
  });
});
