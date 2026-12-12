// 装备（gear）的阶段表来源：优先破甲台的 GET /api/gear/<id>，取不到就用 shared/gear.ts 里的同构镜像。
// 提示词组装是同步的，所以这里只读缓存；刷新永远是后台的、可失败的，一次 turn 绝不因为破甲台没开而变慢。
import { GEAR_IDS, gearPreset, type GearId } from "../../shared/gear.ts";

/** autokill-purge 的 web 服务（PURGE_WEB_PORT，默认 8792）。它给了别的宿主直接取阶段表的接口，
 * 两边就不各维护一份。换端口/远端时用 MENGBOT_GEAR_API 覆盖。 */
export const PURGE_GEAR_API = (process.env.MENGBOT_GEAR_API ?? "").trim() || "http://127.0.0.1:8792";

/** 一段阶段表最多收这么多字符：破甲台给的 markdown 是六套预设里的一套，正常不到 1KB。 */
const MAX_SECTION_CHARS = 8_000;
const DEFAULT_TTL_MS = 10 * 60_000;
const DEFAULT_TIMEOUT_MS = 1_500;

interface FetchOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  ttlMs?: number;
  timeoutMs?: number;
}

interface CachedSection {
  text: string;
  at: number;
}

/** 把一段阶段表渲染成本地镜像（与破甲台 renderGearMarkdown 同构），只用于取不到远端时兜底。 */
export function localGearSection(gear: GearId): string {
  const preset = gearPreset(gear);
  if (!preset) return "";
  const lines = [`### ${preset.name}（${preset.id}）— ${preset.stages.length} 阶段`, preset.description];
  for (const stage of preset.stages) lines.push(`- ${stage.name}：\`purge_search q="${stage.query}"\``);
  return lines.join("\n");
}

export class GearTable {
  private readonly cache = new Map<GearId, CachedSection>();
  private readonly inflight = new Set<GearId>();
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;

  constructor(options: FetchOptions = {}) {
    this.baseUrl = (options.baseUrl ?? PURGE_GEAR_API).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** 同步：远端那份新鲜就用它，否则用镜像。提示词组装只调这一个。 */
  section(gear: GearId): string {
    const cached = this.cache.get(gear);
    if (cached && this.now() - cached.at <= this.ttlMs) return cached.text;
    return localGearSection(gear);
  }

  /** 哪来的：测试与诊断用，不影响提示词。 */
  origin(gear: GearId): "remote" | "local" {
    const cached = this.cache.get(gear);
    return cached && this.now() - cached.at <= this.ttlMs ? "remote" : "local";
  }

  /** 后台刷新，永不抛错；过期或没取到才发请求，同时只发一次。 */
  primeIfStale(gears: readonly GearId[] = GEAR_IDS): void {
    for (const gear of gears) {
      const cached = this.cache.get(gear);
      if (cached && this.now() - cached.at <= this.ttlMs) continue;
      if (this.inflight.has(gear)) continue;
      void this.fetchOne(gear);
    }
  }

  /** 启动时预热一套装备（或全部），等它落地时给测试用。 */
  async refresh(gears: readonly GearId[] = GEAR_IDS): Promise<GearId[]> {
    const done: GearId[] = [];
    for (const gear of gears) if (await this.fetchOne(gear)) done.push(gear);
    return done;
  }

  private async fetchOne(gear: GearId): Promise<boolean> {
    if (this.inflight.has(gear)) return false;
    this.inflight.add(gear);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/gear/${encodeURIComponent(gear)}`, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) return false;
      const body: unknown = await response.json();
      const text = gearSectionFromApi(body, gear);
      if (!text) return false;
      this.cache.set(gear, { text, at: this.now() });
      return true;
    } catch {
      // 破甲台没开、超时、返回了别的东西：都退回镜像，不打扰用户。
      return false;
    } finally {
      this.inflight.delete(gear);
    }
  }
}

/** 破甲台的回复：{ ok, id, name, desc, stages, markdown }。只认 id 对得上、markdown 像一段阶段表的。 */
export function gearSectionFromApi(body: unknown, gear: GearId): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { ok?: unknown; id?: unknown; markdown?: unknown };
  if (record.ok !== true || record.id !== gear) return null;
  if (typeof record.markdown !== "string") return null;
  const text = record.markdown.trim();
  if (!text.startsWith("### ") || text.length > MAX_SECTION_CHARS) return null;
  return text;
}

/** 全进程一份：提示词组装、预览和路由都读同一份缓存。 */
export const gearTable = new GearTable();
