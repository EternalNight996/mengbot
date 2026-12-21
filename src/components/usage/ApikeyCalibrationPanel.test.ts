// The authoritative apikey panel: clear sync states, safe stale fallback, full model ids and lifecycle/status wording.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApikeyCalibrationItem, ApikeyUsageSnapshot } from "../../../shared/apikey-usage";

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, api: vi.fn(() => new Promise(() => {})), useStore: () => ({ state: actual.initialState, dispatch: vi.fn() }) };
});
const { setLocale } = await import("@/lib/i18n");
const {
  APIKEY_CALIBRATION_POLL_MS, ApikeyCalibrationPanel, calibrationItemStatus, calibrationStatusView, calibrationUsageText,
  formatAuthoritativeCny, formatDreamcoins,
} = await import("./ApikeyCalibrationPanel");

afterEach(() => setLocale("en"));

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const item = (overrides: Partial<ApikeyCalibrationItem> = {}): ApikeyCalibrationItem => ({
  id: "chat:req-1", recordType: "chat", capability: "chat", model: "deepseek-account/deepseek-v4-pro", status: "success", statusCode: 200,
  estimated: false, at: iso(T0 - 60_000), completedAtMs: T0 - 60_000, inputTokens: 120, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0, durationMs: 900,
  quantity: 150, unit: "token", tier: null, unitPrice: null, pointsMicro: 1_234_500, points: 123.45, cny: 1.2345, chargedPointsMicro: 1_234_500, chargedPoints: 123.45,
  refundedPoints: 0, duePoints: null, uncollectedPoints: 0, estimatedPoints: null, taskId: null, eventKey: null, requestId: "req-1", ...overrides,
});
const video = (overrides: Partial<ApikeyCalibrationItem> = {}) => item({
  id: "media:video:task:task-42", recordType: "media", capability: "video", model: "doubao-seedance-2-5-flash-261115-very-long-actual-model-id", status: "estimated", statusCode: null,
  estimated: true, inputTokens: 0, outputTokens: 0, quantity: 4, unit: "second", tier: "720p", chargedPoints: 100, chargedPointsMicro: 1_000_000, points: 100, pointsMicro: 1_000_000, cny: 1,
  estimatedPoints: 100, duePoints: 100, taskId: "task-42", eventKey: "video:task:task-42", requestId: "video:task:task-42", ...overrides,
});
const snapshot = (overrides: Partial<ApikeyUsageSnapshot> = {}): ApikeyUsageSnapshot => ({
  status: "ok", source: "apikey", scope: "account", basis: "ledger-net", accountOrigin: "https://apikey.mengbot.com.cn", intervalMs: 180_000,
  lastAttemptAt: iso(T0), lastSuccessAt: iso(T0), nextSyncAt: iso(T0 + 180_000), errorCode: null, errorMessage: null,
  items: [item(), video()], total: 120, counts: { chat: 80, media: 40 }, hasMore: true, complete: false, fetchedPages: 2, stale: false, ...overrides,
});
const render = (snap: ApikeyUsageSnapshot | null, localError: string | null = null) => renderToStaticMarkup(createElement(ApikeyCalibrationPanel, { snapshot: snap, localError }));
const visible = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

describe("authoritative apikey calibration panel", () => {
  it("shows a loading state before the first snapshot and only reads the local route every 20 seconds", () => {
    const html = render(null);
    expect(visible(html)).toContain("apikey account charges (authoritative)");
    expect(visible(html)).toContain("From apikey · dreamcoins actually charged");
    expect(visible(html)).toContain("Syncing the apikey account charge snapshot");
    expect(visible(html)).toContain("cannot be added together or treated as equal");
    expect(APIKEY_CALIBRATION_POLL_MS).toBe(20_000);
    expect(APIKEY_CALIBRATION_POLL_MS).toBeGreaterThanOrEqual(15_000);
    expect(APIKEY_CALIBRATION_POLL_MS).toBeLessThanOrEqual(30_000);
  });

  it("shows a neutral local-only card, not an authoritative header, for non-aggregate users", () => {
    const disabled = snapshot({ status: "disabled", errorCode: "not_connected", errorMessage: "MengBot 账号未连接", items: [], total: null, counts: null, complete: false, lastSuccessAt: null, nextSyncAt: null, accountOrigin: null });
    const html = render(disabled);
    const text = visible(html);
    expect(html).toContain('data-mode="local-only"');
    expect(html).toContain('data-testid="apikey-cal-status">Local records</span>');
    expect(text).toContain("Self-configured models · local records");
    expect(text).toContain("You are not using a MengBot aggregate account, so there is no apikey platform bill to calibrate against");
    expect(text).toContain("Usage below comes from this device");
    expect(text).toContain("costs are local list-price estimates or unpriced");
    expect(text).toContain("final amounts follow each model provider");
    for (const forbidden of ["apikey account charges (authoritative)", "From apikey", "dreamcoins actually charged", "ledger-net", "apikey-cal-basis", "text-success", "ShieldCheck", 'role="alert"', "apikey-cal-row", "undefined", "NaN"]) expect(html).not.toContain(forbidden);
    setLocale("zh");
    const zhHtml = render(disabled);
    const zhText = visible(zhHtml);
    expect(zhText).toContain("自配模型模式 · 本机记录");
    expect(zhText).toContain("当前未使用 MengBot 聚合账号，没有 apikey 平台账单可用于校准。下方用量来自本机记录；费用为本地刊例估算或未计价，最终以各模型服务商账单为准。");
    expect(zhHtml).toContain('data-mode="local-only"');
    for (const forbidden of ["apikey 账号实扣（权威口径）", "来自 apikey · 实扣梦币", "ledger-net", "apikey-cal-basis", "text-success", "ShieldCheck", 'role="alert"']) expect(zhHtml).not.toContain(forbidden);
  });

  it("keeps unsupported credentials and unlisted gateways neutral, without asking the user to sign in again", () => {
    for (const [code, reason] of [["unsupported_credential", "This type of account credential is not supported for automatic calibration"], ["not_our_gateway", "This account gateway is not enabled for automatic calibration"]] as const) {
      const html = render(snapshot({ status: "disabled", errorCode: code, errorMessage: "disabled", items: [], total: null, counts: null, complete: false, lastSuccessAt: null, nextSyncAt: null, accountOrigin: null }));
      const text = visible(html);
      expect(text).toContain("Self-configured models · local records");
      expect(text).toContain("You are not using a MengBot aggregate account");
      expect(text).toContain(reason);
      expect(html).toContain('data-testid="apikey-cal-disabled-reason"');
      expect(text).not.toMatch(/sign in|log in again|re-login/i);
      for (const forbidden of ["apikey account charges (authoritative)", "From apikey", "ledger-net", "apikey-cal-basis", "text-success", "ShieldCheck", 'role="alert"']) expect(html).not.toContain(forbidden);
    }
  });

  it("renders authoritative rows: full model ids, tokens vs requested video seconds/tier/task, states and charged money", () => {
    const html = render(snapshot());
    const text = visible(html);
    for (const part of [
      "Synced", "Last calibrated", "Next sync", "Every 3 min", "Source https://apikey.mengbot.com.cn",
      "Account records: 120 (chat 80 · media 40)", "Calibrated 2 rows across 2 page(s)", "Only the most recent 2 rows were fetched",
      "Recent authoritative charges", "Showing the latest 2 of 2 calibrated rows", "ledger-net",
      "Chat tokens · in 120 / out 30 tokens", "deepseek-account/deepseek-v4-pro", "Succeeded", "123.45", "¥1.23",
      "Video · 4s requested", "tier 720p", "task task-42", "doubao-seedance-2-5-flash-261115-very-long-actual-model-id", "Estimated charge held · awaiting settlement", "100", "¥1.00",
    ]) expect(text).toContain(part);
    expect(html).toContain("doubao-seedance-2-5-flash-261115-very-long-actual-model-id");
    expect(html).toContain("max-h-[22rem] overflow-auto");
    expect(html).toContain("min-w-[760px]");
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain('data-mode="local-only"');
    expect(text).toContain("apikey account charges (authoritative)");
    expect(text).toContain("From apikey · dreamcoins actually charged");
    expect(text).not.toContain("Partial");
    expect(text).not.toContain("Local estimate (not paid)");
  });

  it("maps every media settlement state and chat outcome without treating estimates as final", () => {
    const states: Array<[string, string]> = [
      ["charged", "Charged"], ["settled", "Settled"], ["refunded", "Refunded"], ["estimated", "Estimated charge held · awaiting settlement"],
      ["underpaid_due", "Settled · top-up failed, balance due"], ["uncollected", "Charge failed · not booked"], ["failed_unrefunded", "Failed · no refund"],
      ["failed", "Failed · not charged"], ["adjustment_only", "Adjustment only"],
    ];
    for (const [status, label] of states) expect(calibrationItemStatus(video({ status })).label).toBe(label);
    expect(calibrationItemStatus(item({ status: "timeout" }))).toMatchObject({ label: "Timed out", tone: "warn" });
    expect(calibrationItemStatus(item({ status: "cancelled" }))).toMatchObject({ label: "Cancelled", tone: "warn" });
    expect(calibrationItemStatus(item({ status: "", statusCode: 502 })).label).toBe("Failed");
    const refunded = render(snapshot({ items: [video({ status: "settled", chargedPoints: 80, cny: 0.8, refundedPoints: 20 })] }));
    expect(visible(refunded)).toContain("Settled");
    expect(visible(refunded)).toContain("refunded 20 dreamcoins");
    expect(visible(refunded)).toContain("80");
  });

  it("shows legacy media rows as legacy with no invented model, and formats tiny authoritative amounts without rounding to zero", () => {
    const legacy = video({ id: "media:video:old", model: null, status: "adjustment_only", quantity: null, tier: null, taskId: null, chargedPoints: 0.1234, cny: 0.001234 });
    const html = render(snapshot({ items: [legacy], complete: true, hasMore: false, total: 1, counts: { chat: 0, media: 1 } }));
    const text = visible(html);
    expect(text).toContain("Legacy record · model not recorded");
    expect(text).toContain("Video · requested seconds not recorded");
    expect(text).toContain("Adjustment only");
    expect(text).toContain("0.1234");
    expect(text).toContain("¥0.0012");
    expect(text).not.toContain("null");
    expect(calibrationUsageText({ ...legacy, quantity: 3 })).toBe("Video · 3s requested");
    expect(formatDreamcoins(123.45001)).toBe("123.45");
    expect(formatAuthoritativeCny(0.001234)).toBe("¥0.0012");
    expect(formatAuthoritativeCny(1)).toBe("¥1.00");
  });

  it("keeps last good rows and marks them stale on failure, with a longer retry already scheduled", () => {
    const failed = snapshot({ status: "error", errorCode: "network", errorMessage: "无法连接 apikey 用量接口", stale: true, lastAttemptAt: iso(T0 + 720_000), nextSyncAt: iso(T0 + 720_000 + 360_000), fetchedPages: 2 });
    expect(calibrationStatusView(failed).key).toBe("apikeyCal.status.errorRetained");
    const html = render(failed);
    const text = visible(html);
    expect(text).toContain("Sync failed · showing last good data");
    expect(text).toContain("Could not reach apikey (network)");
    expect(text).toContain("Showing the last successful calibration");
    expect(text).toContain("deepseek-account/deepseek-v4-pro");
    expect(text).toContain("doubao-seedance-2-5-flash-261115-very-long-actual-model-id");
    expect(html.match(/data-testid="apikey-cal-row"/g)).toHaveLength(2);
    expect(html).toContain('role="alert"');
    expect(text).toContain("apikey account charges (authoritative)");
    expect(text).toContain("From apikey · dreamcoins actually charged");
    expect(html).toContain("bg-danger/10");
    expect(html).not.toContain('data-mode="local-only"');
  });

  it("asks for apikey sign-in again on authentication failure and never prints a token", () => {
    const auth = snapshot({ status: "auth_failed", errorCode: "unauthorized", errorMessage: "apikey 账号鉴权失效", stale: true });
    const html = render(auth);
    const text = visible(html);
    expect(text).toContain("Sign-in expired");
    expect(text).toContain("apikey rejected the current account credential");
    expect(text).toContain("no credential is shown here");
    expect(text).toContain("Showing the last successful calibration");
    expect(text).not.toMatch(/mb_acct_|Bearer\s/);
    expect(html).not.toContain("mb_acct_");
  });

  it("shows refreshing with retained rows as syncing and a cached snapshot as stale until the first success", () => {
    const cached = render(snapshot({ status: "connecting", stale: true, nextSyncAt: null }));
    expect(visible(cached)).toContain("Syncing…");
    expect(visible(cached)).toContain("Showing the last successful calibration");
    expect(cached.match(/data-testid="apikey-cal-row"/g)).toHaveLength(2);
  });

  it("renders the basis the server reported and warns when the local snapshot route is lost while keeping rows", () => {
    const html = render(snapshot({ basis: "ledger-net-v2" }), "local snapshot route down");
    const text = visible(html);
    expect(html).toContain('data-testid="apikey-cal-basis">ledger-net-v2</span>');
    expect(html).toContain('data-testid="apikey-cal-local-error"');
    expect(text).toContain("Lost the local calibration snapshot: local snapshot route down");
    expect(text).toContain("Showing the last state received");
    expect(html.match(/data-testid="apikey-cal-row"/g)).toHaveLength(2);
  });

  it("uses the Chinese authoritative wording for stateless zh accounts", () => {
    setLocale("zh");
    const html = render(snapshot({ items: [video({ status: "settled", model: null }), video({ id: "media:img", capability: "image", model: "doubao-seedream-5-5-actual", status: "failed_unrefunded", quantity: 2, unit: "image", tier: "2K", taskId: null })] }));
    const text = visible(html);
    for (const part of ["apikey 账号实扣（权威口径）", "来自 apikey · 实扣梦币", "已校准", "上次校准", "下次预计", "每 3 分钟", "账号明细共 120 条（对话 80 · 媒体 40）", "仅取到最近 2 条", "最近权威扣费明细",
      "类型 / 用量", "模型", "状态", "实扣梦币", "人民币", "视频 · 4 秒（请求）", "档位 720p", "任务 task-42", "旧版未记录模型", "已结算", "失败未退款", "图片 · 2 张", "doubao-seedream-5-5-actual"]) expect(text).toContain(part);
    expect(text).toContain("不可直接相加或视为相等");
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("NaN");
  });
});
