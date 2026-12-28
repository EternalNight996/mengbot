import { describe, expect, it } from "vitest";
import { OWN_GATEWAY_BUNDLE_ID, VENDOR_BUNDLES, vendorBundle } from "./model-catalog/capability-bundles.ts";
import { bundlePatch, bundlePlan, capabilityWiring, vendorSummaries } from "./vendor-bundles.ts";

describe("what a vendor bundle fills in", () => {
  it("wires pictures, clips, realtime and judgement, and says why the rest is not wired", () => {
    const moss = vendorBundle("moss")!;
    expect(capabilityWiring(moss, "realtime")).toMatchObject({ status: "wired", slot: "openaiLiveKey" });
    expect(capabilityWiring(moss, "chat")).toMatchObject({ status: "not-wired" });
    expect(capabilityWiring(moss, "tts")).toMatchObject({ status: "not-wired" });
    expect((capabilityWiring(moss, "tts") as { reason: string }).reason).toMatch(/speech/i);
  });

  it("never writes a capability that needs a pair of credentials", () => {
    const ark = vendorBundle("ark")!;
    expect(capabilityWiring(ark, "realtime")).toMatchObject({ status: "not-wired" });
    expect((capabilityWiring(ark, "realtime") as { reason: string }).reason).toContain("App ID");
  });

  it("merges one vendor's capabilities into a single config patch with one slot each", () => {
    const planned = bundlePatch("ark");
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(Object.keys(planned.patch).sort()).toEqual(["decider", "imageGen", "videoGen"]);
    expect(planned.slots.map((entry) => entry.slot).sort()).toEqual(["customImageApiKey", "openrouterDeciderKey", "videoGenApiKey"]);
    // The plan is a patch, not a half-write: nothing outside the vendor's own sections is touched.
    expect(planned.patch.tts).toBeUndefined();
  });

  it("takes a narrowed capability list", () => {
    const planned = bundlePatch("dashscope", ["decision"]);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.patch.decider).toMatchObject({ provider: "openrouter", openrouterModel: "qwen-plus" });
  });

  it("refuses a vendor it does not know, and one with nothing fillable", () => {
    expect(bundlePatch("nobody")).toMatchObject({ ok: false });
    expect(bundlePatch("deepseek", ["video"])).toMatchObject({ ok: false });
  });

  it("lists every vendor with an entry per capability it offers", () => {
    const summaries = vendorSummaries();
    expect(summaries.map((summary) => summary.id)).toEqual(VENDOR_BUNDLES.map((bundle) => bundle.id));
    for (const summary of summaries) {
      expect(summary.keyUrl).toMatch(/^https:\/\//);
      for (const entry of summary.capabilities) {
        expect(entry.baseUrl).toMatch(/^(https|wss):\/\//);
        // A vendor may offer a capability it cannot fill yet: Ark's live calls need the speech console's App ID and
        // name no model, so the entry carries the reason instead of an invented id. Whatever we do fill must name it.
        if (entry.status === "wired") expect(entry.model).not.toBe("");
        if (entry.status === "not-wired") expect(entry.reason).toBeTruthy();
      }
    }
  });

  it("fills our gateway's chat from the same key, and says why its live calls are not open yet", () => {
    const own = vendorBundle(OWN_GATEWAY_BUNDLE_ID)!;
    // Chat through our gateway is a plain OpenAI-compatible endpoint, so one key fills it — unlike every other vendor,
    // whose chat runs on an engine.
    expect(capabilityWiring(own, "chat")).toMatchObject({
      status: "wired",
      slot: "openaiCompat",
      patch: { openaiCompat: { url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } },
    });
    expect(capabilityWiring(own, "decision")).toMatchObject({ status: "wired", slot: "openrouterDeciderKey" });
    // The static table does not claim live calls at all; the gateway's catalogue is what adds them.
    expect(capabilityWiring(own, "realtime")).toMatchObject({ status: "not-wired" });
  });

  it("adds live calls only from the gateway's catalogue, and explains why filling it waits", () => {
    // Once GET /v1/catalog names realtime, the capability arrives — but without a confirmed transport the provider entry
    // still says why, and that reason must reach the screen instead of a filled-but-failing setting.
    const withLive = {
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
      capabilities: {
        ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!.capabilities,
        realtime: { baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "mengbot-realtime", auth: "bearer" as const },
      },
    };
    const realtime = capabilityWiring(withLive, "realtime");
    expect(realtime).toMatchObject({ status: "not-wired" });
    expect((realtime as { reason: string }).reason).toMatch(/probe-channels|openai-ws|协议/);
  });

  it("opens live calls once the catalogue names the transport", () => {
    // 目录给了 protocol=openai-ws 就等于说"上游身份已确认"，此时不该再被 provider 的旧提示挡住。
    const agreed = {
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
      capabilities: {
        realtime: {
          baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime",
          model: "mengbot-realtime",
          auth: "bearer" as const,
          protocol: "openai-ws",
        },
      },
    };
    expect(capabilityWiring(agreed, "realtime")).toMatchObject({
      status: "wired",
      slot: "openaiLiveKey",
      patch: { live: { provider: "mengbot", liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", liveModel: "mengbot-realtime" } },
    });
  });

  it("plans our gateway's fillable capabilities into one patch", () => {
    const planned = bundlePatch(OWN_GATEWAY_BUNDLE_ID);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(Object.keys(planned.patch).sort()).toEqual(["decider", "openaiCompat"]);
    expect(planned.slots.map((entry) => entry.slot).sort()).toEqual(["openaiCompat", "openrouterDeciderKey"]);
  });

  it("takes the gateway's own table when the caller passes it", () => {
    const remote = {
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
      capabilities: {
        chat: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-hunyuan", auth: "bearer" as const },
        image: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "hy-image", auth: "bearer" as const },
      },
    };
    const planned = bundlePatch(OWN_GATEWAY_BUNDLE_ID, undefined, [remote]);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.patch.openaiCompat).toMatchObject({ url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-hunyuan" });
    expect(planned.patch.imageGen).toMatchObject({ customModel: "hy-image", provider: "custom" });
  });

  it("writes the video protocol the gateway published, and leaves it alone for Ark", () => {
    const withVideo = (protocol?: string) => ({
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
      capabilities: {
        video: {
          baseUrl: "https://apikey.mengbot.com.cn/api/v1",
          model: "mengbot-video",
          auth: "bearer" as const,
          ...(protocol ? { protocol } : {}),
        },
      },
    });
    expect(capabilityWiring(withVideo("openai-video"), "video")).toMatchObject({
      status: "wired",
      slot: "videoGenApiKey",
      patch: { videoGen: { protocol: "openai-video", model: "mengbot-video", enabled: true } },
    });
    // Ark's task shape is the setting's default, so it must not be written as an explicit choice.
    const ark = capabilityWiring(withVideo("ark-task"), "video");
    expect(ark.status).toBe("wired");
    if (ark.status !== "wired") throw new Error("expected a wired video capability");
    expect((ark.patch.videoGen as Record<string, unknown>).protocol).toBeUndefined();
  });

  it("fills speech only for a vendor that serves OpenAI's /audio/speech", () => {
    const gateway = {
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
      capabilities: {
        tts: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-tts", auth: "bearer" as const, protocol: "openai-speech" },
      },
    };
    expect(capabilityWiring(gateway, "tts")).toMatchObject({
      status: "wired",
      slot: "ttsCompatKey",
      patch: { tts: { provider: "chatterbox", baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-tts" } },
    });
    // MOSS speaks its own protocol on its own path: pointing the compatible speaker at it would fail on the first word.
    const moss = vendorBundle("moss")!;
    expect(capabilityWiring(moss, "tts")).toMatchObject({ status: "not-wired" });
  });

  it("takes one capability from another vendor without a second pass through the wizard", () => {
    const planned = bundlePlan(OWN_GATEWAY_BUNDLE_ID, { overrides: { image: "ark" } });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    // Pictures come from Ark, everything else from our gateway.
    expect(planned.patch.imageGen).toMatchObject({ provider: "custom", customModel: "doubao-seedream-5-0-pro-260628", customUrl: "https://ark.cn-beijing.volces.com/api/v3" });
    expect(planned.patch.openaiCompat).toMatchObject({ url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" });
    expect(planned.slots.find((slot) => slot.capability === "image")).toMatchObject({ vendor: "ark", slot: "customImageApiKey" });
    expect(planned.slots.find((slot) => slot.capability === "chat")).toMatchObject({ vendor: OWN_GATEWAY_BUNDLE_ID });
  });

  it("says so when the chosen override cannot fill that capability", () => {
    expect(bundlePlan(OWN_GATEWAY_BUNDLE_ID, { overrides: { video: "deepseek" } })).toMatchObject({ ok: false });
    expect(bundlePlan(OWN_GATEWAY_BUNDLE_ID, { overrides: { image: "nobody" } })).toMatchObject({ ok: false });
  });

  // Pictures are the first capability the gateway prices per unit, and the first with more than one price point.
  const pricedGateway = () => ({
    ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!,
    capabilities: {
      ...vendorBundle(OWN_GATEWAY_BUNDLE_ID)!.capabilities,
      image: {
        baseUrl: "https://apikey.mengbot.com.cn/api/v1",
        model: "seedream-image-v5.0-flash",
        auth: "bearer" as const,
        protocol: "openai-images",
        price: { unit: "image", points: 20, cny: 0.2, chargedOn: "成功响应", source: "mengbot-own" },
        tiers: [
          { id: "economy", label: "便宜快档", model: "seedream-image-v5.0-flash", points: 20, cny: 0.2 },
          { id: "quality", label: "画质档", model: "hy-image-v3.5-preview", points: 25, cny: 0.25 },
        ],
      },
    },
  });

  it("carries the price and the tiers into the summary the screen draws", () => {
    const summary = vendorSummaries([pricedGateway()])[0]!;
    const image = summary.capabilities.find((entry) => entry.capability === "image")!;
    expect(image.price).toMatchObject({ unit: "image", points: 20, chargedOn: "成功响应" });
    expect(image.tiers?.map((tier) => tier.id)).toEqual(["economy", "quality"]);
  });

  it("writes the tier's model for pictures and leaves the other capabilities on theirs", () => {
    const planned = bundlePlan(OWN_GATEWAY_BUNDLE_ID, { tiers: { image: "quality" } }, [pricedGateway()]);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.patch.imageGen).toMatchObject({ provider: "custom", customModel: "hy-image-v3.5-preview", enabled: true, chat: true });
    // Chat is untouched: a tier is a model choice inside one capability, not a second vendor.
    expect(planned.patch.openaiCompat).toMatchObject({ model: "mengbot-deepseek-flash" });
    expect(planned.slots.find((slot) => slot.capability === "image")).toMatchObject({ tier: "quality", model: "hy-image-v3.5-preview" });
  });

  it("defaults to the capability's own model when no tier is chosen", () => {
    const planned = bundlePlan(OWN_GATEWAY_BUNDLE_ID, {}, [pricedGateway()]);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.patch.imageGen).toMatchObject({ customModel: "seedream-image-v5.0-flash" });
    expect(planned.slots.find((slot) => slot.capability === "image")).not.toHaveProperty("tier");
  });

  it("refuses a tier the vendor does not offer, instead of silently keeping the default", () => {
    expect(bundlePlan(OWN_GATEWAY_BUNDLE_ID, { tiers: { image: "gold" } }, [pricedGateway()])).toMatchObject({ ok: false });
    // A tier for a capability with no tiers at all is the same mistake.
    expect(bundlePlan(OWN_GATEWAY_BUNDLE_ID, { tiers: { chat: "quality" } }, [pricedGateway()])).toMatchObject({ ok: false });
  });
});
