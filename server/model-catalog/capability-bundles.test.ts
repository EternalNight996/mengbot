import { describe, expect, it } from "vitest";
import { CAPABILITIES, OWN_GATEWAY_BUNDLE_ID, VENDOR_BUNDLES, capabilityLine, capabilityNote, missingCapabilities, vendorBundle } from "./capability-bundles.ts";

describe("the aggregated vendors", () => {
  it("gives every vendor a unique id, a key page and docs", () => {
    const ids = VENDOR_BUNDLES.map((bundle) => bundle.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const bundle of VENDOR_BUNDLES) {
      expect(bundle.name.trim(), bundle.id).not.toBe("");
      expect(bundle.keyUrl, bundle.id).toMatch(/^https:\/\//);
      expect(bundle.docsUrl, bundle.id).toMatch(/^https:\/\//);
      expect(Object.keys(bundle.capabilities).length, bundle.id).toBeGreaterThan(0);
    }
  });

  it("names every capability with an address and a model, and says who needs more than a key", () => {
    for (const bundle of VENDOR_BUNDLES) {
      for (const [capability, entry] of Object.entries(bundle.capabilities)) {
        expect(CAPABILITIES, bundle.id).toContain(capability);
        expect(entry!.baseUrl, bundle.id + "/" + capability).toMatch(/^(https|wss):\/\//);
        expect(entry!.model.trim(), bundle.id + "/" + capability).not.toBe("");
        expect(["bearer", "app-id-and-token"], bundle.id + "/" + capability).toContain(entry!.auth);
      }
    }
    // The one vendor that cannot do realtime with a plain bearer key says so instead of pretending.
    const ark = vendorBundle("ark")!;
    expect(capabilityNote(ark, "realtime")).toContain("App ID");
    expect(capabilityNote(ark, "image")).toContain("api/plan");
  });

  it("covers chat, image, speech and realtime across the table, so one key can replace five setups", () => {
    for (const capability of ["chat", "image", "realtime"] as const) {
      expect(VENDOR_BUNDLES.filter((bundle) => bundle.capabilities[capability]).length, capability).toBeGreaterThan(1);
    }
    expect(VENDOR_BUNDLES.some((bundle) => bundle.capabilities.tts)).toBe(true);
    expect(VENDOR_BUNDLES.some((bundle) => bundle.capabilities.asr)).toBe(true);
    expect(VENDOR_BUNDLES.some((bundle) => bundle.capabilities.video)).toBe(true);
  });

  it("says what a vendor offers and what it does not", () => {
    const moss = vendorBundle("moss")!;
    expect(capabilityLine(moss)).toContain("chat");
    expect(capabilityLine(moss)).toContain("realtime");
    expect(missingCapabilities(moss)).toContain("image");
    expect(vendorBundle("nobody")).toBeUndefined();
    expect(vendorBundle("  moss  ")).toBe(moss);
  });

  it("opens on our own gateway, and claims only the capabilities we have seen a channel for", () => {
    expect(VENDOR_BUNDLES[0]?.id).toBe(OWN_GATEWAY_BUNDLE_ID);
    const own = vendorBundle(OWN_GATEWAY_BUNDLE_ID)!;
    expect(own.name).toContain("MengBot");
    expect(own.capabilities.chat?.baseUrl).toBe("https://apikey.mengbot.com.cn/api/v1");
    expect(own.capabilities.decision?.model).toBe(own.capabilities.chat?.model);
    // Pictures, clips, speech, transcription and live calls arrive from GET /v1/catalog: the static table must not
    // name a model id we have not seen the gateway serve.
    expect(missingCapabilities(own).sort()).toEqual(["asr", "image", "realtime", "tts", "video"]);
  });
});
