// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => vi.fn());

vi.mock("@/state/api", () => {
  class ApiError extends Error {
    status: number;
    body?: Record<string, unknown>;
    constructor(message: string, status: number, body?: Record<string, unknown>) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.body = body;
    }
  }
  return { api: apiMock, ApiError };
});

async function fresh() {
  vi.resetModules();
  return import("./workbench-catalog");
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "mengbot.workbench",
    formatVersion: 1,
    id: "official-short-video",
    name: "Short video studio",
    tagline: "Shape an idea into a shootable plan.",
    icon: "clapperboard",
    version: "1.0.0",
    host: ">=0.1.36 <1.0.0",
    source: { kind: "official" },
    permissions: ["chat.context"],
    capabilities: ["script.plan"],
    tools: [],
    home: {
      hero: { title: "From idea to a shootable plan", subtitle: "Write in chat." },
      quickGroups: [{ id: "plan", title: "Plan on paper", description: "No tools.", tasks: [
        { id: "script", title: "Write a script", description: "A spoken script", prompt: "Write the script." },
      ] }],
      experts: [{ id: "director", name: "Director", title: "Story lead", description: "Turns ideas into scripts.", instructions: "Guide the writer." }],
    },
    ...overrides,
  };
}

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { manifest: manifest(), origin: "builtin", active: true, ...overrides };
}

beforeEach(() => {
  apiMock.mockReset();
});

describe("workbench catalog parsing", () => {
  it("accepts bundled and market entries with their origin and optional content identity", async () => {
    const { parseWorkbenchCatalog } = await fresh();
    const entries = parseWorkbenchCatalog({
      workbenches: [
        entry(),
        entry({
          origin: "market",
          digest: "payload-digest",
          rawSha256: "a".repeat(64),
          manifest: manifest({
            id: "official-podcast",
            name: "Podcast studio",
            version: "2.1.0",
            icon: "mic",
            capabilities: ["script.plan", "future.capability"],
            home: {
              hero: { title: "Outline episodes", subtitle: "From idea to a running order." },
              quickGroups: [{ id: "outline", title: "Outline", tasks: [
                { id: "episode-outline", title: "Outline an episode", description: "A running order", prompt: "Plan it.", roleId: "producer", tools: [] },
              ] }],
              experts: [{ id: "producer", name: "Producer", title: "Show runner", description: "Shapes episodes.", instructions: "Guide." }],
            },
          }),
        }),
      ],
    });
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ origin: "builtin", active: true });
    expect(entries[0]!.digest).toBeUndefined();
    expect(entries[0]!.manifest.home.quickGroups[0]!.tasks[0]!.id).toBe("script");
    expect(entries[1]).toMatchObject({ origin: "market", active: true, digest: "payload-digest", rawSha256: "a".repeat(64) });
    expect(entries[1]!.manifest.id).toBe("official-podcast");
    expect(entries[1]!.manifest.home.quickGroups[0]!.tasks[0]).toMatchObject({ id: "episode-outline", roleId: "producer", tools: [] });
    expect(entries[1]!.manifest.home.experts[0]!.name).toBe("Producer");
  });

  it("rejects a malformed catalog instead of rendering an empty or half gallery", async () => {
    const { parseWorkbenchCatalog } = await fresh();
    expect(() => parseWorkbenchCatalog(null)).toThrow(/invalid workbench catalog/);
    expect(() => parseWorkbenchCatalog({})).toThrow(/invalid workbench catalog/);
    expect(() => parseWorkbenchCatalog({ workbenches: {} })).toThrow(/invalid workbench catalog/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ origin: "third-party" })] })).toThrow(/origin/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ active: false })] })).toThrow(/active/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ digest: 42 })] })).toThrow(/digest/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ manifest: manifest({ source: { kind: "community" } }) })] })).toThrow(/source/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ manifest: manifest({ formatVersion: 2 }) })] })).toThrow(/format/);
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ manifest: manifest({ home: { hero: { title: "Only a title" }, quickGroups: [], experts: [] } }) })] })).toThrow(/hero/);
    const noTaskId = manifest();
    (noTaskId.home as { quickGroups: Array<{ tasks: Array<Record<string, unknown>> }> }).quickGroups[0]!.tasks[0]!.id = 7;
    expect(() => parseWorkbenchCatalog({ workbenches: [entry({ manifest: noTaskId })] })).toThrow(/tasks\[0\]\.id/);
    // Two active entries with the same id would make resolution ambiguous.
    expect(() => parseWorkbenchCatalog({ workbenches: [entry(), entry({ origin: "market" })] })).toThrow(/duplicate/);
  });
});

describe("workbench catalog store", () => {
  it("starts idle, loads once for concurrent callers, publishes ready entries and reuses them", async () => {
    let release!: (value: unknown) => void;
    apiMock.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    const client = await fresh();
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "idle", entries: [], error: null });
    const listener = vi.fn();
    client.subscribeWorkbenchCatalog(listener);
    const first = client.loadWorkbenchCatalog();
    const second = client.loadWorkbenchCatalog();
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "loading", entries: [] });
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith("/api/workbenches");
    release({ workbenches: [entry()] });
    await Promise.all([first, second]);
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "ready", error: null, refreshing: false });
    expect(client.workbenchCatalogSnapshot().entries.map((item) => item.manifest.id)).toEqual(["official-short-video"]);
    // A ready snapshot is reused without another host read.
    await client.loadWorkbenchCatalog();
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();
  });

  it("keeps a failed first read as an error with no entries, and recovers only after a successful retry", async () => {
    apiMock.mockRejectedValueOnce(new Error("offline"));
    const client = await fresh();
    await client.loadWorkbenchCatalog();
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "error", entries: [], error: "offline", refreshing: false });
    apiMock.mockResolvedValueOnce({ workbenches: [entry()] });
    await client.loadWorkbenchCatalog(true);
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "ready", error: null });
    expect(client.workbenchCatalogSnapshot().entries).toHaveLength(1);
  });

  it("treats a malformed successful answer as an error, never as an empty catalog", async () => {
    apiMock.mockResolvedValueOnce({ workbenches: "nope" });
    const client = await fresh();
    await client.loadWorkbenchCatalog();
    expect(client.workbenchCatalogSnapshot().status).toBe("error");
    expect(client.workbenchCatalogSnapshot().error).toMatch(/invalid workbench catalog/);
  });

  it("keeps the last good entries visible when a later refresh fails, with the refresh error recorded", async () => {
    apiMock.mockResolvedValueOnce({ workbenches: [entry()] });
    const client = await fresh();
    await client.loadWorkbenchCatalog();
    apiMock.mockRejectedValueOnce(new Error("host restarted"));
    await client.loadWorkbenchCatalog(true);
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "error", error: "host restarted", refreshing: false });
    expect(client.workbenchCatalogSnapshot().entries).toHaveLength(1);
    apiMock.mockResolvedValueOnce({ workbenches: [] });
    await client.loadWorkbenchCatalog(true);
    // An explicitly successful empty answer is the only way the gallery shows its empty state.
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "ready", error: null, entries: [] });
  });

  it("queues a forced refresh behind an in-flight read so a post-install reload never reuses the old answer", async () => {
    let releaseFirst!: (value: unknown) => void;
    let releaseSecond!: (value: unknown) => void;
    apiMock.mockReturnValueOnce(new Promise((resolve) => { releaseFirst = resolve; }));
    apiMock.mockReturnValueOnce(new Promise((resolve) => { releaseSecond = resolve; }));
    const client = await fresh();
    const initial = client.loadWorkbenchCatalog();
    const forced = client.loadWorkbenchCatalog(true);
    expect(apiMock).toHaveBeenCalledTimes(1);
    releaseFirst({ workbenches: [entry()] });
    await initial;
    // The forced read starts after the first settles; the earlier entries stay visible as a refresh in progress.
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(2));
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "ready", refreshing: true });
    expect(client.workbenchCatalogSnapshot().entries[0]!.manifest.version).toBe("1.0.0");
    const updated = manifest({ version: "2.0.0", name: "Short video studio 2" });
    releaseSecond({ workbenches: [entry({ origin: "market", manifest: updated, digest: "d", rawSha256: "b".repeat(64) })] });
    await forced;
    expect(apiMock).toHaveBeenCalledTimes(2);
    expect(client.workbenchCatalogSnapshot()).toMatchObject({ status: "ready", refreshing: false, error: null });
    expect(client.workbenchCatalogSnapshot().entries[0]).toMatchObject({ origin: "market" });
    expect(client.workbenchCatalogSnapshot().entries[0]!.manifest.version).toBe("2.0.0");
  });
});

describe("renderer catalog: local community workbenches", () => {
  const community = (overrides: Record<string, unknown> = {}) => manifest({ formatVersion: 2, id: "my-cover-notes", name: "我的封面笔记", tagline: "把选题到封面的步骤固定下来", icon: "file-text", source: { kind: "community" }, author: { name: "张三", url: "https://example.com/author" }, capabilities: ["script.plan"], ...overrides });
  it("parses origin=local with v2 community source and author untouched as plain data", async () => {
    const { parseWorkbenchCatalog } = await fresh();
    const [entry] = parseWorkbenchCatalog({ workbenches: [{ origin: "local", active: true, manifest: community() }] });
    expect(entry).toMatchObject({ origin: "local", active: true, manifest: { formatVersion: 2, source: { kind: "community" }, author: { name: "张三", url: "https://example.com/author" } } });
    expect(entry!.digest).toBeUndefined();
  });
  it("rejects malformed community authors instead of rendering a half card", async () => {
    const { parseWorkbenchCatalog } = await fresh();
    const parse = (m: Record<string, unknown>) => parseWorkbenchCatalog({ workbenches: [{ origin: "local", active: true, manifest: m }] });
    expect(() => parse(community({ author: undefined }))).toThrow(/author/);
    expect(() => parse(community({ author: { name: "" } }))).toThrow(/author.name/);
    expect(() => parse(community({ author: { name: "x".repeat(41) } }))).toThrow(/author.name/);
    expect(() => parse(community({ author: { name: "张三", url: "http://example.com" } }))).toThrow(/author.url/);
    expect(() => parse(community({ author: { name: "张三", url: "https://u:p@example.com" } }))).toThrow(/author.url/);
    expect(() => parse(community({ formatVersion: 1 }))).toThrow(/source.kind/);
    expect(() => parse(community({ source: { kind: "official" }, author: undefined }))).toThrow(/format/);
  });
});
