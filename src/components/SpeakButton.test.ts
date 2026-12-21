import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { resetSpeechRoutingCacheForTests } from "@/lib/speech-routing";
import type { ConfigStatus } from "@/state/store";
import { SpeakButton } from "./SpeakButton";

const render = (tts: ConfigStatus["tts"], extra: Partial<{ voiceId: string; localVoice: boolean }> = {}) =>
  renderToStaticMarkup(createElement(SpeakButton, { text: "hello", messageId: "m1", tts, localVoice: false, ...extra }));

beforeEach(() => { setLocale("en"); resetSpeechRoutingCacheForTests(); });
afterEach(() => { resetSpeechRoutingCacheForTests(); });

describe("SpeakButton effective route", () => {
  it("appends the actual MengBot read-aloud platform and model to aria-label and title", () => {
    const html = render({ configured: true, ready: true, voice: "female-shaonv", provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd" });
    expect(html).toContain(`aria-label="${t("chat.speak.read")} · MengBot 聚合 · minimax-speech-2.8-hd"`);
    expect(html).toContain(`title="${t("chat.speak.read")} · MengBot 聚合 · minimax-speech-2.8-hd"`);
  });

  it("names a self-configured speech platform and model", () => {
    const html = render({ configured: true, ready: true, voice: "fish-v", provider: "fish", source: "own", platformLabel: "Fish Audio", model: "s2.1-pro" });
    expect(html).toContain(`aria-label="${t("chat.speak.read")} · Fish Audio · s2.1-pro"`);
  });

  it("keeps the disabled setup label and adds the server's not-configured reason without guessing", () => {
    const html = render({ configured: false, ready: false, voice: "", provider: "moss", source: "none", platformLabel: "MOSS", model: "moss-tts", reason: "还没有配置语音合成" });
    expect(html).toContain("disabled");
    expect(html).toContain("还没有配置语音合成");
    expect(html).not.toContain("MengBot 聚合");
  });
});
