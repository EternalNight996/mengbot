// What the MengBot gateway declares for one realtime model, translated into what this client can drive.
//
// The aggregate /v1/catalog lists several realtime relays behind one capability: MOSS-Live
// ("moss-live"), 豆包 Seeduplex ("seeduplex") and 豆包音视频 Realtime ("seed-realtime"). They are
// different wire protocols. A model is executable here only when (a) the gateway declares its
// route available and (b) this build has a driver that speaks the protocol. Everything else is
// reported with a reason so settings can keep the model visible but disabled, and the resolver
// never falls back to sending another protocol's frames for it.
import type { CapabilityModelRoute } from "../model-catalog/capability-bundles.ts";

/** Client state machines that can speak a MengBot gateway realtime relay. */
export type GatewayRealtimeDriver = "moss" | "seeduplex";

export interface RealtimeCatalogSource {
  /** Capability default model (the relay the gateway picked first). */
  model: string;
  /** Capability-level protocol; describes the default relay only. */
  protocol?: string;
  /** Per-model routes from the catalogue's model_routes / relays. */
  modelRoutes?: Readonly<Record<string, CapabilityModelRoute>>;
}

export interface GatewayRealtimeTransport {
  /** Protocol exactly as the gateway advertised it ("moss-live", "moss", "seeduplex"); "" when undeclared. */
  protocol: string;
  /** The client state machine that speaks it; absent when this build has none. */
  driver?: GatewayRealtimeDriver;
  /** Gateway-relative relay path (validated). */
  path?: string;
  /** Wire model the driver must name in its own first frame (Seeduplex session.create.session.model). */
  wireModel?: string;
  /** Gateway-declared availability: only an explicit `true` counts. */
  available: boolean;
  /** True only when the route is available and a client driver can speak it end to end. */
  executable: boolean;
  /** Why `executable` is false. */
  reason?: string;
}

/** The one Seeduplex model the aggregate currently sells. */
export const GATEWAY_SEEDUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
/** The aggregate relay's original (and still default) MOSS-Live model. */
export const GATEWAY_MOSS_MODEL = "moss-vl-realtime-1.0";

/**
 * Conservative fallback for that exact model id only, used when older or partial catalogue metadata omits
 * the route fields. It is keyed by the full id, never by a model-name prefix, and it never turns an
 * explicitly unavailable route into an available one.
 */
const KNOWN_SEEDUPLEX_ROUTE = { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1" } as const;

const RELAY_PATH = /^\/[A-Za-z0-9._~/-]{1,299}$/;
function relayPathOf(value: string | undefined): string | undefined {
  const path = (value ?? "").trim();
  const traversal = path.split("/").some((segment) => segment === "." || segment === "..");
  return RELAY_PATH.test(path) && !path.includes("//") && !traversal ? path : undefined;
}

/** Which client driver speaks a gateway relay protocol; null when this build has none. */
export function gatewayRealtimeDriver(protocol: string | undefined): GatewayRealtimeDriver | null {
  const value = (protocol ?? "").trim().toLowerCase();
  if (value === "moss-live" || value === "moss") return "moss";
  if (value === "seeduplex") return "seeduplex";
  return null;
}

/** The transport of one model in the gateway's realtime capability. */
export function classifyGatewayRealtime(source: RealtimeCatalogSource, model: string): GatewayRealtimeTransport {
  const declared = source.modelRoutes?.[model];
  let protocol: string | undefined;
  let path: string | undefined;
  let wireModel: string | undefined;
  let available = false;
  let declaredReason: string | undefined;

  if (declared) {
    protocol = declared.protocol.trim();
    path = relayPathOf(declared.path);
    wireModel = declared.wireModel?.trim() || undefined;
    available = declared.available === true;
    declaredReason = declared.reason?.trim() || undefined;
  } else if (!source.modelRoutes && model === GATEWAY_SEEDUPLEX_MODEL) {
    // An older or partial catalogue that lists the known Seeduplex model but carries no per-model routes at all:
    // the same exact-id fallback applies. The MOSS-only legacy rule below must never hand a Seeduplex model to MOSS.
    protocol = KNOWN_SEEDUPLEX_ROUTE.protocol;
    path = KNOWN_SEEDUPLEX_ROUTE.path;
    wireModel = KNOWN_SEEDUPLEX_ROUTE.wireModel;
    available = true;
  } else if (!source.modelRoutes) {
    // Pre-relay catalogues: the aggregate only ever served MOSS-Live, and the oldest ones carried no protocol at all.
    // Every model the gateway listed there was served by that one relay, so the old behaviour is kept for this shape only.
    protocol = (source.protocol ?? "").trim() || "moss";
    // Catalogues from before the relay rewrite labelled that single relay "openai-ws" even though it forwarded MOSS
    // frames (the client always spoke MOSS to it). The exact relay model id keeps those catalogues working; this is
    // not a prefix rule and does not apply once the gateway publishes per-model routes.
    if (model === GATEWAY_MOSS_MODEL && protocol === "openai-ws") protocol = "moss";
    available = true;
  } else if (model === GATEWAY_SEEDUPLEX_MODEL) {
    // Per-model routes exist but this exact known Seeduplex model was left out: the conservative fallback applies.
    protocol = KNOWN_SEEDUPLEX_ROUTE.protocol;
    path = KNOWN_SEEDUPLEX_ROUTE.path;
    wireModel = KNOWN_SEEDUPLEX_ROUTE.wireModel;
    available = true;
  } else {
    // The gateway publishes per-model routes and this model is not among them: its transport is unknown.
    return { protocol: "", available: false, executable: false, reason: "网关未在模型目录中声明该模型的实时线路" };
  }

  // Partial metadata for the exact known Seeduplex model: fill only the missing wire fields. Declared availability still wins.
  if (model === GATEWAY_SEEDUPLEX_MODEL && protocol === KNOWN_SEEDUPLEX_ROUTE.protocol) {
    path ??= KNOWN_SEEDUPLEX_ROUTE.path;
    wireModel ??= KNOWN_SEEDUPLEX_ROUTE.wireModel;
  }

  const announced = protocol ?? "";
  const driver = gatewayRealtimeDriver(announced) ?? undefined;
  let reason: string | undefined;
  if (!driver) {
    reason = announced ? `当前客户端尚不支持该实时线路协议（${announced}）` : "网关未声明该模型的实时线路协议";
  } else if (!available) {
    reason = declaredReason ? `网关实时线路当前不可用：${declaredReason}` : "网关实时线路当前不可用";
  } else if (driver === "seeduplex" && (!path || !wireModel)) {
    reason = "网关未声明完整的 Seeduplex 线路参数（路径或 wire model）";
  }
  return {
    protocol: announced,
    ...(driver ? { driver } : {}),
    ...(path ? { path } : {}),
    ...(wireModel ? { wireModel } : {}),
    available,
    executable: reason === undefined,
    ...(reason ? { reason } : {}),
  };
}

/** Turns an https/http gateway API base into its WebSocket origin. */
export function gatewayWsOrigin(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol === "https:") url.protocol = "wss:";
    else if (url.protocol === "http:") url.protocol = "ws:";
    else if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
    return url.origin;
  } catch { return null; }
}

/** The relay URL the gateway mounts a model on: gateway origin + the route path it declared. */
export function gatewayRelayUrl(gatewayBaseUrl: string, relayPath: string | undefined): string | null {
  const origin = gatewayWsOrigin(gatewayBaseUrl);
  if (!origin) return null;
  const path = relayPathOf(relayPath);
  if (!path) return null;
  return `${origin}${path}`;
}
