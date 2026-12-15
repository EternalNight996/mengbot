import { afterEach, describe, expect, it } from "vitest";
import { engineErrorText } from "./engine-error-text";
import { setLocale } from "./i18n";

/** The raw check failure from the first screen screenshot: DeepSeek Harness installed, but no key on its route. */
const DSH_MISSING_KEY = "DeepSeek Harness couldn't answer: DeepSeek Harness background Internal error: turn failed: llm-deepseek: no API key for provider route \"deepseek-official\"; store DEEPSEEK_API_KEY through the credentials service (the web models page writes it), or export DEEPSEEK_API_KEY in the environment.";
const DSH_CHINESE_MISSING_KEY = "DeepSeek Harness 缺少可用的 API Key，请先配置密钥，或换用其他 AI。";

afterEach(() => setLocale("en"));

describe("connection-check errors in the reader's language", () => {
  it("shows the screenshot's DeepSeek Harness missing-key failure in plain Chinese, with none of the raw diagnostics", () => {
    setLocale("zh");
    const shown = engineErrorText(DSH_MISSING_KEY);
    expect(shown).toBe(DSH_CHINESE_MISSING_KEY);
    expect(shown).toContain("DeepSeek Harness");
    for (const raw of [/no api key/i, /DEEPSEEK_API_KEY/i, /Internal error/i, /provider route/i, /credentials service/i, /couldn't answer/i, /llm-deepseek/i, /turn failed/i]) {
      expect(shown).not.toMatch(raw);
    }
    // A regional tag that resolves to the same pack gets the same words.
    expect(setLocale("zh-CN")).toBe("zh");
    expect(engineErrorText(DSH_MISSING_KEY)).toBe(DSH_CHINESE_MISSING_KEY);
  });

  it("localizes the raw internal failure even when its outer \"couldn't answer\" wrapper is gone", () => {
    setLocale("zh");
    const raw = DSH_MISSING_KEY.slice(DSH_MISSING_KEY.indexOf("DeepSeek Harness background"));
    expect(engineErrorText(raw, "DeepSeek Harness")).toBe(DSH_CHINESE_MISSING_KEY);
    expect(engineErrorText(raw)).toBe(DSH_CHINESE_MISSING_KEY);
  });

  it("keeps the exact English message for English and other non-Chinese locales", () => {
    const samples = [
      DSH_MISSING_KEY,
      "Claude isn't signed in on this computer anymore. Sign in again, then check again.",
      "Claude didn't answer within 90 seconds.",
      "Your Claude account is out of credits. Add credits with Claude, then run it again.",
      "spawn codex ENOENT with key sk-proj-abcdefghijklmnopqrstuvwxyz0123456789",
    ];
    for (const raw of samples) {
      expect(engineErrorText(raw, "Claude")).toBe(raw);
      setLocale("de");
      expect(engineErrorText(raw, "Claude"), "another language keeps the server's English until its pack carries these words").toBe(raw);
      setLocale("en");
    }
  });

  it("translates every plain-English reason the server's check writes, keeping the AI's name", () => {
    setLocale("zh");
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["Claude isn't signed in on this computer anymore. Sign in again, then check again.", "Claude 在这台电脑上的登录已失效。请重新登录，然后再检查一次。"],
      ["Claude didn't answer within 90 seconds.", "Claude 在 90 秒内没有回应。请过一分钟再检查一次。"],
      ["Grok didn't answer within 5 seconds.", "Grok 在 5 秒内没有回应。请过一分钟再检查一次。"],
      ["Claude answered with nothing. Check again in a minute.", "Claude 没有返回任何内容。请过一分钟再检查一次。"],
      ["Claude didn't answer. Check again in a minute.", "Claude 没有回应。请过一分钟再检查一次。"],
      ["Your Claude account is out of credits (Claude says: \"Your credit balance is too low\"). Add credits with Claude, then run it again.", "你的 Claude 账户余额或额度不足。请先为 Claude 补充额度，然后再试一次。"],
      ["This Claude account has reached its usage limit (Claude says: \"You have reached your weekly limit\"), which resets Dec 1, 10:00 AM. Until then, switch this bot to another AI.", "这个 Claude 账户已达到用量上限。请等待额度重置，或把这个机器人切换到其他 AI。"],
      ["This Claude account has reached its usage limit. Wait for it to reset, or switch this bot to another AI.", "这个 Claude 账户已达到用量上限。请等待额度重置，或把这个机器人切换到其他 AI。"],
      ["Claude hit a rate limit (HTTP 429; Claude says: \"Too many requests\"). Wait a minute, then run it again.", "Claude 触发了频率限制。请稍等一分钟，然后再试一次。"],
      ["Claude is overloaded right now (HTTP 529; Claude says: \"Overloaded\"). This is usually temporary, so try again in a few minutes.", "Claude 当前负载过高。这通常是暂时的，请过几分钟再试一次。"],
      ["Claude had a temporary server problem (HTTP 500). Try again in a few minutes.", "Claude 遇到了临时服务器问题。请过几分钟再试一次。"],
      ["Claude refused this turn as an invalid request because the input schema of one of this bot's tools uses a form Claude does not accept, so nothing ran. Turn off the MCP server or app that tool comes from for this bot, or switch the bot to another AI.", "Claude 拒绝了这次请求：机器人某个工具的输入格式不被接受，因此没有执行任何操作。请关闭提供该工具的 MCP 服务器或应用，或把机器人切换到其他 AI。"],
      ["Claude refused this turn because this model takes at most 128 tools and this bot offers more, even with its tool lists trimmed, so nothing ran. Turn off some of this bot's apps or MCP servers, or switch the bot to another model.", "Claude 拒绝了这次请求：这个模型能使用的工具数量少于机器人当前提供的数量，因此没有执行任何操作。请关闭机器人的部分应用或 MCP 服务器，或把机器人切换到其他模型。"],
      ["Claude stopped with an error (HTTP 403; Claude says: \"Forbidden\").", "Claude 出错并停止了。请重试，或把这个机器人切换到其他 AI。"],
    ];
    for (const [raw, expected] of cases) expect(engineErrorText(raw, "Claude"), raw.slice(0, 48)).toBe(expected);
  });

  it("recognizes common raw provider failures that reach the screen without the server's wrapper", () => {
    setLocale("zh");
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["Not logged in · Please run /login", "Claude 在这台电脑上的登录已失效。请重新登录，然后再检查一次。"],
      ["OAuth token expired; please sign in again", "Claude 在这台电脑上的登录已失效。请重新登录，然后再检查一次。"],
      ["invalid api key sk-ant-secret-value", "Claude 的 API Key 无效或已过期，请更新密钥，或换用其他 AI。"],
      ["402 Payment Required", "你的 Claude 账户余额或额度不足。请先为 Claude 补充额度，然后再试一次。"],
      ["HTTP 429 Too Many Requests", "Claude 触发了频率限制。请稍等一分钟，然后再试一次。"],
      ["usage limit reached for this account", "这个 Claude 账户已达到用量上限。请等待额度重置，或把这个机器人切换到其他 AI。"],
      ["529 overloaded", "Claude 当前负载过高。这通常是暂时的，请过几分钟再试一次。"],
      ["request timed out after 30000ms", "Claude 响应超时。请过一分钟再检查一次。"],
      ["fetch failed", "无法连接到 Claude。请检查网络连接，然后再试一次。"],
      ["HTTP 503 Service Unavailable", "Claude 遇到了临时服务器问题。请过几分钟再试一次。"],
      ["HTTP 400 Bad Request", "Claude 拒绝了这次请求。请检查配置后重试，或换用其他 AI。"],
      ["empty response from model", "Claude 没有返回任何内容。请过一分钟再检查一次。"],
      ["No response received", "Claude 没有回应。请过一分钟再检查一次。"],
    ];
    for (const [raw, expected] of cases) expect(engineErrorText(raw, "Claude"), raw).toBe(expected);
  });

  it("falls back to a friendly Chinese sentence for unknown English errors and never echoes secrets or raw internals", () => {
    setLocale("zh");
    const secret = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789";
    for (const raw of [
      `spawn codex ENOENT with key ${secret}`,
      `Unexpected token '<' in JSON at position 0 (key ${secret})`,
      "DeepSeek Harness couldn't answer: DSH_PLUGIN_CRASH at Object.<anonymous> (/opt/app/internal.js:42) with token plain-secret-value",
    ]) {
      const shown = engineErrorText(raw, "Claude");
      expect(shown, raw).toBe(`${raw.includes("DeepSeek Harness") ? "DeepSeek Harness" : "Claude"} 未通过连接测试。请稍后重试，或换用其他 AI。`);
      for (const leaked of [/sk-proj/i, /plain-secret/, /DSH_PLUGIN_CRASH/, /ENOENT/, /Unexpected token/, /Object\.<anonymous>/, /DEEPSEEK_API_KEY/]) expect(shown).not.toMatch(leaked);
    }
  });

  it("drops provider reasons and embedded secrets even when the failure is a known kind", () => {
    setLocale("zh");
    const credits = "Your Claude account is out of credits (Claude says: \"balance sk-ant-secret-12345 empty\"). Add credits with Claude, then run it again.";
    const shown = engineErrorText(credits, "Claude");
    expect(shown).toBe("你的 Claude 账户余额或额度不足。请先为 Claude 补充额度，然后再试一次。");
    expect(shown).not.toMatch(/sk-ant|balance|Claude says/i);
    const missing = "DeepSeek Harness couldn't answer: llm-deepseek: no API key for provider route \"deepseek-official\"; DEEPSEEK_API_KEY=sk-live-secret-987";
    expect(engineErrorText(missing)).toBe(DSH_CHINESE_MISSING_KEY);
  });

  it("leaves an already-Chinese reason alone and handles missing input", () => {
    setLocale("zh");
    expect(engineErrorText("已经在中文里说明的原因。", "Claude")).toBe("已经在中文里说明的原因。");
    expect(engineErrorText(undefined)).toBe("");
    expect(engineErrorText(null)).toBe("");
    expect(engineErrorText("")).toBe("");
  });

  it("also serves Traditional Chinese readers without falling back to the raw English", () => {
    expect(setLocale("zh-TW")).toBe("zh-tw");
    const shown = engineErrorText(DSH_MISSING_KEY);
    expect(shown).toBe("DeepSeek Harness 缺少可用的 API Key，請先設定金鑰，或改用其他 AI。");
    expect(shown).not.toMatch(/no api key|DEEPSEEK_API_KEY|Internal error/i);
    expect(engineErrorText("Claude didn't answer within 90 seconds.", "Claude")).toBe("Claude 在 90 秒內沒有回應。請過一分鐘再檢查一次。");
  });
});
