// deepseek 桌面端 (DeepSeek Harness desktop GUI) as a MengBot engine.
//
// Unlike `dshDesktop` (the CLI bundled inside the app, spoken to over ACP stdio), this driver owns no protocol: it
// drives the app's visible window through the bundled cua-driver, one turn per fresh GUI conversation. The desktop
// app keeps its own model and tools; each turn adds a fresh empty workspace so nothing runs in the person's existing project.
// Background helpers (titles, summaries, permission review) are deliberately not provided: they would type into the
// same visible window. The model catalog is one honest placeholder, never a fabricated model name or price.
import { randomUUID } from "node:crypto";

import type {
  DriverCreateInput, ModelCatalog, ProviderAdapter, ProviderDriver, ProviderInstance, ProviderSnapshot, RuntimeEvent, RuntimeEventListener,
} from "../../contracts.ts";
import { newEventId } from "../../contracts.ts";
import { DSH_DESKTOP_DOWNLOAD_URL } from "../../engine/dsh-desktop.ts";
import { createCuaCli, discoverHarnessWindow, resolveCuaDriverPath, type CuaCli } from "./cua-cli.ts";
import { bridgeAvailable, runBridgeTurn } from "./bridge.ts";
import { GuiTurnError, runGuiTurn } from "./run-turn.ts";

export const DSH_GUI_DRIVER_KIND = "dshGui";
export const DSH_GUI_DISPLAY_NAME = "deepseek 桌面端";
export const DSH_GUI_MODEL_ID = "gui";
export const DSH_GUI_TIMEOUT_ENV = "MENGBOT_DSH_GUI_TIMEOUT_MS";
export const DSH_GUI_DEFAULT_TIMEOUT_MS = 180_000;

/** One placeholder: the model is chosen in the desktop window itself and is not reported back. No price, no window. */
export const DSH_GUI_MODELS: ModelCatalog = {
  default: DSH_GUI_MODEL_ID,
  options: [{ id: DSH_GUI_MODEL_ID, label: "由 deepseek 桌面端决定" }],
};

export interface DshGuiConfig {
  /** Explicit cua-driver.exe; absent resolves the bundled copy. */
  driverPath?: string;
  /** Ceiling for one GUI turn, in milliseconds. */
  timeoutMs?: number;
  /** Parent folder under which each turn creates its own fresh empty workspace (默认 ~/.mengbot/dsh-gui-workspaces). */
  workspaceRoot?: string;
  /** auto prefers the injected DSH Host plugin and falls back to CUA; bridge requires it; cua keeps the visible UIA driver only. */
  transport?: "auto" | "bridge" | "cua";
  /** Discovery file written by the DSH plugin (默认 ~/.dsh/mengbot-bridge/bridge.json). */
  bridgeFile?: string;
}

export function decodeDshGuiConfig(raw: unknown): DshGuiConfig {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("dshGui config must be an object");
  const input = raw as Record<string, unknown>;
  const config: DshGuiConfig = {};
  if (input.driverPath !== undefined) {
    if (typeof input.driverPath !== "string" || !input.driverPath.trim()) throw new Error("dshGui driverPath must be a non-empty string");
    config.driverPath = input.driverPath.trim();
  }
  if (input.timeoutMs !== undefined) {
    if (typeof input.timeoutMs !== "number" || !Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0) throw new Error("dshGui timeoutMs must be a positive number");
    config.timeoutMs = Math.round(input.timeoutMs);
  }
  if (input.workspaceRoot !== undefined) {
    if (typeof input.workspaceRoot !== "string" || !input.workspaceRoot.trim()) throw new Error("dshGui workspaceRoot must be a non-empty string");
    config.workspaceRoot = input.workspaceRoot.trim();
  }
  if (input.transport !== undefined) {
    if (!["auto", "bridge", "cua"].includes(String(input.transport))) throw new Error("dshGui transport must be auto, bridge or cua");
    config.transport = input.transport as DshGuiConfig["transport"];
  }
  if (input.bridgeFile !== undefined) {
    if (typeof input.bridgeFile !== "string" || !input.bridgeFile.trim()) throw new Error("dshGui bridgeFile must be a non-empty string");
    config.bridgeFile = input.bridgeFile.trim();
  }
  return config;
}

function configuredTimeout(config: DshGuiConfig): number {
  if (config.timeoutMs) return config.timeoutMs;
  const fromEnv = Number(process.env[DSH_GUI_TIMEOUT_ENV]);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? Math.round(fromEnv) : DSH_GUI_DEFAULT_TIMEOUT_MS;
}

interface ActiveTurn {
  threadId: string;
  turnId: string;
  abort: AbortController;
  done: Promise<void>;
  resolveDone: () => void;
}

function createDshGuiInstance(input: DriverCreateInput<DshGuiConfig>): ProviderInstance {
  const config = input.config ?? {};
  const listeners = new Set<RuntimeEventListener>();
  const active = new Map<string, ActiveTurn>();
  let current: ActiveTurn | null = null;
  let client: CuaCli | null = null;
  let disposed = false;

  const emit = (event: RuntimeEvent): void => {
    for (const listener of Array.from(listeners)) {
      try { listener(event); } catch (error) { console.warn(`[dsh-gui] event listener failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
  };
  const eventBase = (threadId: string, turnId: string) => ({
    eventId: newEventId(), provider: DSH_GUI_DRIVER_KIND, providerInstanceId: input.instanceId,
    threadId, turnId, createdAt: new Date().toISOString(),
  });
  const getClient = (): CuaCli => {
    if (!client) {
      const driverPath = resolveCuaDriverPath({ explicit: config.driverPath });
      if (!driverPath) throw new GuiTurnError("driver_missing", "未找到随应用提供的 cua-driver.exe，无法驱动 deepseek 桌面端。");
      client = createCuaCli({ driverPath });
    }
    return client;
  };

  const adapter: ProviderAdapter = {
    provider: DSH_GUI_DRIVER_KIND,
    // The window decides its own model and tools; MengBot cannot mount MCP servers or switch models inside it.
    capabilities: { sessionModelSwitch: "unsupported" },
    async sendTurn(turnInput) {
      if (disposed) throw new Error("deepseek 桌面端 驱动已释放");
      if (current) throw new Error("deepseek 桌面端 正在处理另一个回合：它只有一个可见窗口，请等当前回合结束后再试。");
      const { threadId } = turnInput;
      const turnId = `dsh-gui-${randomUUID()}`;
      let resolveDone!: () => void;
      const done = new Promise<void>((resolve) => { resolveDone = resolve; });
      const entry: ActiveTurn = { threadId, turnId, abort: new AbortController(), done, resolveDone };
      active.set(threadId, entry);
      current = entry;
      emit({ ...eventBase(threadId, turnId), type: "turn.started" });
      emit({ ...eventBase(threadId, turnId), type: "session.started", sessionId: null, model: null });
      void (async () => {
        try {
          const bridged = config.transport === "cua" ? null : await runBridgeTurn({
            prompt: turnInput.text,
            timeoutMs: configuredTimeout(config),
            signal: entry.abort.signal,
            ...(config.bridgeFile ? { bridgeFile: config.bridgeFile } : {}),
          });
          if (!bridged && config.transport === "bridge") {
            throw new GuiTurnError("driver_unavailable", "DSH 桥接插件未运行；请确认 MengBot 桥接插件已在 DeepSeek Harness 中启用。");
          }
          const text = bridged?.text ?? (await runGuiTurn({
              prompt: turnInput.text,
              timeoutMs: configuredTimeout(config),
              signal: entry.abort.signal,
              client: getClient(),
              session: `mengbot-dsh-gui-${process.pid}`,
              ...(config.workspaceRoot ? { workspaceRoot: config.workspaceRoot } : {}),
            })).text;
          if (entry.abort.signal.aborted) {
            emit({ ...eventBase(threadId, turnId), type: "turn.completed", ok: false, stopReason: "interrupted", cost: null });
          } else {
            emit({ ...eventBase(threadId, turnId), type: "item.completed", itemType: "assistant_text", text });
            emit({ ...eventBase(threadId, turnId), type: "turn.completed", ok: true, stopReason: "end_turn", cost: null });
          }
        } catch (error) {
          if (entry.abort.signal.aborted || (error instanceof GuiTurnError && error.code === "aborted")) {
            emit({ ...eventBase(threadId, turnId), type: "turn.completed", ok: false, stopReason: "interrupted", cost: null });
          } else {
            const message = `deepseek 桌面端：${error instanceof Error ? error.message : String(error)}`.slice(0, 2_000);
            emit({ ...eventBase(threadId, turnId), type: "runtime.error", message, terminal: true });
            emit({ ...eventBase(threadId, turnId), type: "turn.completed", ok: false, stopReason: "error", cost: null });
          }
        } finally {
          if (active.get(threadId) === entry) active.delete(threadId);
          if (current === entry) current = null;
          resolveDone();
        }
      })();
      return { turnId };
    },
    async interruptTurn(threadId, turnId) {
      const turn = active.get(threadId) ?? (turnId ? [...active.values()].find((candidate) => candidate.turnId === turnId) : undefined);
      if (!turn || (turnId && turn.turnId !== turnId)) return;
      // Stops MengBot waiting and discards any late answer; the visible window is not clicked or stopped here.
      turn.abort.abort();
      await turn.done;
    },
    async respondToRequest() { return "unavailable"; },
    hasSession: (threadId) => active.has(threadId),
    async stopAll() {
      const turns = [...active.values()];
      for (const turn of turns) turn.abort.abort();
      await Promise.all(turns.map((turn) => turn.done));
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };

  return {
    instanceId: input.instanceId,
    driverKind: DSH_GUI_DRIVER_KIND,
    displayName: input.displayName,
    enabled: input.enabled,
    models: DSH_GUI_MODELS,
    modelsUnconfirmed: true,
    async snapshot(): Promise<ProviderSnapshot> {
      if (disposed) return { state: "unavailable", reason: "deepseek 桌面端 驱动已释放。" };
      if (config.transport !== "cua" && await bridgeAvailable(config.bridgeFile)) return { state: "available", authenticated: true, version: null };
      if (config.transport === "bridge") return { state: "unavailable", reason: "DSH 桥接插件未运行；请确认 MengBot 桥接插件已在 DeepSeek Harness 中启用。" };
      if (process.platform !== "win32") return { state: "unavailable", reason: "deepseek 桌面端 GUI 驱动目前仅支持 Windows。" };
      let cli: CuaCli;
      try { cli = getClient(); } catch (error) { return { state: "unavailable", reason: error instanceof Error ? error.message : String(error) }; }
      try {
        await cli.ensureDaemon();
        await discoverHarnessWindow(cli);
        return { state: "available", authenticated: true, version: null };
      } catch (error) {
        return { state: "unavailable", reason: error instanceof Error ? error.message : String(error) };
      }
    },
    // No generateText / generateMemoryText / reviewPermission: each would be a real GUI turn in the same visible window.
    async dispose() {
      if (disposed) return;
      disposed = true;
      const turns = [...active.values()];
      for (const turn of turns) turn.abort.abort();
      await Promise.all(turns.map((turn) => turn.done));
      listeners.clear();
      const held = client;
      client = null;
      if (held) await held.dispose();
    },
    adapter,
  };
}

export const DshGuiDriver: ProviderDriver<DshGuiConfig> = {
  driverKind: DSH_GUI_DRIVER_KIND,
  metadata: { displayName: DSH_GUI_DISPLAY_NAME, access: "custom" },
  install: { docsUrl: DSH_DESKTOP_DOWNLOAD_URL },
  decodeConfig: decodeDshGuiConfig,
  defaultConfig: () => ({}),
  models: DSH_GUI_MODELS,
  async create(input) { return createDshGuiInstance(input); },
};
