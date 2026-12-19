// The gateway's live answer, replayed through this module.
//
// The fixture is a real GET https://apikey.mengbot.com.cn/api/v1/catalog captured on 2026-11-23. It is here because the two
// sides drifted once already: the gateway grew pictures (two price tiers, a different endpoint family) while this
// client still only promised chat and judgement. A captured answer makes that drift a failing test instead of a
// support ticket — rerun `docs` in the apikey repo, drop the new fixture in, and see what the settings screen would
// actually show.
//
// What this pins, in the client's own words:
//   · the four capabilities the gateway serves stop being invisible: chat, decision, image (+ tts once enabled);
//   · a picture carries its price tiers, so the picker can offer cheap vs quality instead of one model;
//   · the capabilities the gateway lists as missing stay missing — we never invent a slot it cannot answer;
//   · the addresses written into settings are the ones the gateway published, not a guess from this side.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createBundleSource, remoteBundleFromCatalog } from "./bundles-remote.ts";
import { VENDOR_BUNDLES } from "./capability-bundles.ts";

const fixtureUrl = new URL("./fixtures/mengbot-catalog.live.json", import.meta.url);
const catalog: unknown = JSON.parse(readFileSync(fileURLToPath(fixtureUrl), "utf8"));

describe("the live gateway catalogue, as this client reads it", () => {
  const bundle = remoteBundleFromCatalog(catalog);

  it("is recognised as our own vendor", () => {
    expect(bundle).not.toBeNull();
    expect(bundle?.id).toBe("mengbot");
    expect(bundle?.keyUrl).toBe("https://apikey-admin.mengbot.com.cn/account");
  });

  it("fills chat and judgement with the gateway's own model ids", () => {
    expect(bundle?.capabilities.chat?.baseUrl).toBe("https://apikey.mengbot.com.cn/api/v1");
    expect(bundle?.capabilities.chat?.model).toBe("mengbot-deepseek-flash");
    expect(bundle?.capabilities.chat?.protocol).toBe("openai-chat");
    expect(bundle?.capabilities.decision?.model).toBe("deepseek-v4-flash-0731");
  });

  it("fills pictures, and keeps both price tiers", () => {
    const image = bundle?.capabilities.image;
    expect(image?.baseUrl).toBe("https://apikey.mengbot.com.cn/api/v1");
    expect(image?.model).toBe("seedream-image-v5.0-flash");
    expect(image?.protocol).toBe("openai-images");
    expect(image?.tiers?.map((tier) => tier.id)).toEqual(["economy", "quality"]);
    expect(image?.tiers?.[0]).toMatchObject({ model: "seedream-image-v5.0-flash", points: 20, cny: 0.2 });
    expect(image?.tiers?.[1]).toMatchObject({ model: "hy-image-v3.5-preview", points: 25, cny: 0.25 });
    expect(image?.price?.unit).toBe("image");
    expect(image?.price?.chargedOn).toBe("成功响应");
  });

  it("does not invent a slot the gateway says it cannot answer", () => {
    for (const capability of ["video", "asr", "realtime"] as const) {
      expect(bundle?.capabilities[capability]).toBeUndefined();
    }
  });

  it("keeps tts out while the gateway reports it blocked, and fills it once it is not", () => {
    expect(bundle?.capabilities.tts).toBeUndefined();
    // The same catalogue with the speech service enabled: the voices come along, so the picker needs no second call.
    const enabled = remoteBundleFromCatalog({
      vendors: [
        {
          id: "mengbot",
          capabilities: {
            tts: {
              base_url: "https://apikey.mengbot.com.cn/api/v1",
              model: "minimax-speech-2.8-hd",
              protocol: "openai-speech",
              voices: [{ id: "female-shaonv", label: "女声·少女" }],
              price: { unit: "1k_chars", points: 10, cny: 0.1, chargedOn: "成功响应" },
            },
          },
        },
      ],
    });
    expect(enabled?.capabilities.tts?.voices?.[0]).toEqual({ id: "female-shaonv", label: "女声·少女" });
    expect(enabled?.capabilities.tts?.price?.unit).toBe("1k_chars");
  });

  it("replaces the static entry instead of sitting next to it", async () => {
    const source = createBundleSource({
      url: "https://gateway.example/v1/catalog",
      fetchImpl: (async () => new Response(JSON.stringify(catalog), { status: 200 })) as typeof fetch,
    });
    const bundles = await source.bundles();
    const ours = bundles.filter((entry) => entry.id === "mengbot");
    expect(ours).toHaveLength(1);
    expect(ours[0]?.capabilities.image?.model).toBe("seedream-image-v5.0-flash");
    // The static table said chat+decision only; the remote answer is allowed to add, never to lose, what we promised.
    const staticEntry = VENDOR_BUNDLES.find((entry) => entry.id === "mengbot");
    expect(staticEntry?.capabilities.chat?.model).toBe("mengbot-deepseek-flash");
    expect(ours[0]?.capabilities.chat?.model).toBe(staticEntry?.capabilities.chat?.model);
  });

  it("survives the gateway being down: the static table still opens settings", async () => {
    const source = createBundleSource({
      url: "https://gateway.example/v1/catalog",
      fetchImpl: (async () => { throw new Error("offline"); }) as typeof fetch,
    });
    const bundles = await source.bundles();
    expect(bundles).toEqual(VENDOR_BUNDLES);
  });
});
