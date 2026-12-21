// What one vendor's bundle can actually write today. The catalogue in model-catalog/capability-bundles.ts says what each
// vendor offers; this says which of those the app has a real setting for, so the settings screen fills what it can and
// says plainly what it cannot — instead of pretending a key alone turns speech or transcription on.
import {
  CAPABILITIES,
  OWN_GATEWAY_BUNDLE_ID,
  VENDOR_BUNDLES,
  vendorBundle,
  type Capability,
  type CapabilityPrice,
  type CapabilityTier,
  type CapabilityVoice,
  type VendorBundle,
} from "./model-catalog/capability-bundles.ts";
import { canonicalLiveProtocol, domesticLiveProvider, doubaoLivRouteFor, isDoubaoLiveProtocol } from "../shared/live-providers.ts";

/** How a capability is wired into the app: a config patch plus the vault slot its key belongs in, or why it is not. */
export type CapabilityWiring =
  | { status: "wired"; patch: Record<string, unknown>; slot: string }
  | { status: "not-wired"; reason: string };

/** Live calls name a provider id, which is the vendor's own id in shared/live-providers.ts. */
const LIVE_PROVIDER: Readonly<Record<string, string>> = { moss: "moss", dashscope: "dashscope", zhipu: "zhipu", ark: "volcengine", [OWN_GATEWAY_BUNDLE_ID]: OWN_GATEWAY_BUNDLE_ID };

export function capabilityWiring(bundle: VendorBundle, capability: Capability): CapabilityWiring {
  const entry = bundle.capabilities[capability];
  if (!entry) return { status: "not-wired", reason: "This vendor does not offer it." };
  if (entry.auth === "app-id-and-token") {
    return { status: "not-wired", reason: "Needs the vendor's App ID and Access Token, which this version does not collect." };
  }
  switch (capability) {
    case "image":
      return {
        status: "wired",
        slot: "customImageApiKey",
        patch: { imageGen: { provider: "custom", customUrl: entry.baseUrl, customModel: entry.model, enabled: true } },
      };
    case "video":
      // The gateway publishes OpenAI's Videos API; a vendor on Ark's task API keeps writing the shape it always did.
      return {
        status: "wired",
        slot: "videoGenApiKey",
        patch: {
          videoGen: {
            baseUrl: entry.baseUrl,
            model: entry.model,
            enabled: true,
            ...(entry.protocol === "openai-video" ? { protocol: "openai-video" as const } : {}),
          },
        },
      };
    case "realtime": {
      const provider = LIVE_PROVIDER[bundle.id];
      if (!provider) return { status: "not-wired", reason: "No realtime provider of ours answers to this vendor yet." };
      // A provider this build already lists may still say why its calls cannot open yet. That reason holds only while
      // the endpoint family is unconfirmed: once the gateway's catalogue names `openai-ws`, the transport is agreed and
      // the capability can be filled.
      const known = domesticLiveProvider(provider);
      // The real gateway publishes transport aliases moss-live / seeduplex / seed-realtime; remoteBundleFromCatalog
      // already stores them canonically, and canonicalLiveProtocol keeps callers that build bundles by hand working.
      const protocol = canonicalLiveProtocol(entry.protocol) ?? entry.protocol;
      const knownTransport = protocol === "openai-ws" || protocol === "moss" || isDoubaoLiveProtocol(protocol);
      if (known?.unavailable && !knownTransport) return { status: "not-wired", reason: known.unavailable };
      // Our gateway relays MOSS and the official Doubao JSON products: an entry that does not announce one of those
      // transports is not something this build can dial, however many models it lists.
      if (provider === "mengbot" && !knownTransport) {
        return { status: "not-wired", reason: "网关的实时语音还没有在目录里确认 transport（需要 protocol: openai-ws / moss-live / seeduplex / seed-realtime）。" };
      }
      if (provider === "mengbot" && isDoubaoLiveProtocol(protocol)) {
        const route = doubaoLivRouteFor(entry.model, protocol);
        if (route) {
          // Gateway catalogue base is .../api/v1/realtime; the driver appends its own /realtime/volc-* suffix to the ws base.
          const base = entry.baseUrl.replace(/\/+$/, "").replace(/\/realtime$/, "");
          return { status: "wired", slot: "openaiLiveKey", patch: { live: { provider: route.provider, liveEndpoint: base + route.path, liveModel: entry.model } } };
        }
      }
      return { status: "wired", slot: "openaiLiveKey", patch: { live: { provider, liveEndpoint: entry.baseUrl, liveModel: entry.model } } };
    }
    case "decision":
      return {
        status: "wired",
        slot: "openrouterDeciderKey",
        patch: { decider: { provider: "openrouter", openrouterBaseUrl: entry.baseUrl, openrouterModel: entry.model, openrouterApi: "chat", enabled: true } },
      };
    case "chat":
      // Our own gateway is the one vendor whose chat is a plain OpenAI-compatible endpoint with a key: every other
      // vendor's chat runs on an engine, which keeps its tools and files, so filling openaiCompat there would be a
      // downgrade dressed as convenience.
      if (bundle.id === OWN_GATEWAY_BUNDLE_ID) {
        return { status: "wired", slot: "openaiCompat", patch: { openaiCompat: { url: entry.baseUrl, model: entry.model } } };
      }
      return { status: "not-wired", reason: "Chat runs on engines: pick it under Model providers, so the bot keeps its tools and files." };
    case "tts":
      // Only a vendor that speaks OpenAI's /audio/speech can be filled here: the "chatterbox" provider is that endpoint,
      // now with the optional bearer key an aggregated gateway needs. A vendor with its own speech protocol stays on
      // the Voice screen's own provider list rather than being pointed at an address it does not serve.
      if (entry.protocol !== "openai-speech") {
        return { status: "not-wired", reason: "Speech still picks from its own provider list: this vendor does not serve OpenAI's /audio/speech." };
      }
      return {
        status: "wired",
        slot: "ttsCompatKey",
        patch: { tts: { provider: "chatterbox", baseUrl: entry.baseUrl, model: entry.model } },
      };
    case "asr":
      // Only a vendor that serves OpenAI's /audio/transcriptions can be filled here; MOSS's private endpoint keeps its
      // own key on the Voice screen. The address and model go to config.transcribe, the key to its own vault slot.
      if (entry.protocol !== "openai-transcribe") {
        return { status: "not-wired", reason: "Transcription still uses its own provider list: this vendor does not serve OpenAI's /audio/transcriptions." };
      }
      return {
        status: "wired",
        slot: "transcribeCompatKey",
        patch: { transcribe: { provider: "openai-compatible", baseUrl: entry.baseUrl, model: entry.model } },
      };
    default:
      return { status: "not-wired", reason: "Unknown capability." };
  }
}

export interface VendorSummary {
  id: string;
  name: string;
  keyUrl: string;
  docsUrl: string;
  capabilities: Array<{
    capability: Capability;
    status: "wired" | "not-wired";
    reason?: string;
    baseUrl: string;
    model: string;
    note?: string;
    /** What one charge buys, when the vendor prices per unit (our gateway: 20 dreamcoin per picture). */
    price?: CapabilityPrice;
    /** The same capability at several price points — pictures: a cheap fast model and a quality one. */
    tiers?: readonly CapabilityTier[];
    /** Voices a speech capability accepts, so the screen does not need a second request. */
    voices?: readonly CapabilityVoice[];
  }>;
}

/** The list the settings screen draws: every vendor, every capability it offers, and whether a key fills it. */
export function vendorSummaries(vendors: readonly VendorBundle[] = VENDOR_BUNDLES): VendorSummary[] {
  return vendors.map((bundle) => ({
    id: bundle.id,
    name: bundle.name,
    keyUrl: bundle.keyUrl,
    docsUrl: bundle.docsUrl,
    capabilities: CAPABILITIES.flatMap((capability) => {
      const entry = bundle.capabilities[capability];
      if (!entry) return [];
      const wiring = capabilityWiring(bundle, capability);
      return [{
        capability,
        status: wiring.status,
        ...(wiring.status === "not-wired" ? { reason: wiring.reason } : {}),
        baseUrl: entry.baseUrl,
        model: entry.model,
        ...(entry.note ? { note: entry.note } : {}),
        ...(entry.price ? { price: entry.price } : {}),
        ...(entry.tiers ? { tiers: entry.tiers } : {}),
        ...(entry.voices ? { voices: entry.voices } : {}),
      }];
    }),
  }));
}

/** Where one capability's setting came from, so the screen can say "pictures: 火山方舟" instead of a silent override. */
export interface PlannedSlot {
  slot: string;
  capability: Capability;
  vendor: string;
  model: string;
  baseUrl: string;
  /** The price tier the person chose, when the capability offers more than one (pictures today). */
  tier?: string;
}

export interface BundlePlanOptions {
  /** Capability → the vendor that should fill it instead of the main one. Empty means "all from the main vendor". */
  overrides?: Readonly<Record<string, string>>;
  capabilities?: readonly Capability[];
  /** Capability → price tier id ("economy" | "quality"). A tier only changes that capability's model. */
  tiers?: Readonly<Record<string, string>>;
}

/**
 * The patch one click applies for the capabilities the app can fill: a single config write, plus the vault slots the
 * keys belong in. The main vendor fills what it can; an override keeps one capability on another vendor, so a person
 * can take pictures from the gateway and live calls from MOSS without configuring either from scratch.
 * A tier picks one of several priced models for the same capability, without touching the others.
 * Capabilities nothing can fill are left alone rather than half-written.
 */
export function bundlePlan(
  vendor: string,
  options: BundlePlanOptions = {},
  vendors: readonly VendorBundle[] = VENDOR_BUNDLES,
): { ok: true; patch: Record<string, unknown>; slots: PlannedSlot[] } | { ok: false; error: string } {
  // The drawn table may be the gateway's (see model-catalog/bundles-remote.ts), so look there first and fall back to
  // the static one for a vendor the gateway does not speak for.
  const primary = vendors.find((entry) => entry.id === vendor) ?? vendorBundle(vendor);
  if (!primary) return { ok: false, error: "Unknown vendor." };
  const wanted = options.capabilities?.length ? options.capabilities : CAPABILITIES;
  const patch: Record<string, unknown> = {};
  const slots: PlannedSlot[] = [];
  for (const capability of wanted) {
    const overrideId = options.overrides?.[capability]?.trim();
    const bundle = overrideId ? vendors.find((entry) => entry.id === overrideId) ?? vendorBundle(overrideId) : primary;
    if (!bundle) return { ok: false, error: "Unknown vendor for " + capability + "." };
    // A chosen override that cannot fill the capability is a person's mistake worth saying out loud, not a silent skip.
    if (overrideId && !bundle.capabilities[capability]) {
      return { ok: false, error: bundle.name + " does not offer " + capability + "." };
    }
    const entry = bundle.capabilities[capability];
    if (!entry) continue;
    // A tier is a model choice inside one capability: swap the model the wiring writes, and leave the rest alone.
    const tierId = options.tiers?.[capability]?.trim();
    const tier = tierId ? entry.tiers?.find((candidate) => candidate.id === tierId) : undefined;
    if (tierId && !tier) return { ok: false, error: bundle.name + " has no " + capability + " tier called " + tierId + "." };
    const effective = tier
      ? { ...bundle, capabilities: { ...bundle.capabilities, [capability]: { ...entry, model: tier.model } } }
      : bundle;
    const wiring = capabilityWiring(effective, capability);
    if (wiring.status !== "wired") continue;
    for (const [key, value] of Object.entries(wiring.patch)) {
      patch[key] = { ...(patch[key] as Record<string, unknown> | undefined), ...(value as Record<string, unknown>) };
    }
    const chosen = effective.capabilities[capability]!;
    slots.push({
      slot: wiring.slot,
      capability,
      vendor: bundle.id,
      model: chosen.model,
      baseUrl: chosen.baseUrl,
      ...(tier ? { tier: tier.id } : {}),
    });
  }
  if (!slots.length) return { ok: false, error: "This vendor has nothing this version can fill." };
  return { ok: true, patch, slots };
}

/** Backwards-compatible shape: the plan without per-slot provenance. */
export function bundlePatch(
  vendor: string,
  capabilities?: readonly Capability[],
  vendors: readonly VendorBundle[] = VENDOR_BUNDLES,
): { ok: true; patch: Record<string, unknown>; slots: Array<{ slot: string; capability: Capability }> } | { ok: false; error: string } {
  const planned = bundlePlan(vendor, { capabilities }, vendors);
  if (!planned.ok) return planned;
  return { ok: true, patch: planned.patch, slots: planned.slots.map(({ slot, capability }) => ({ slot, capability })) };
}
