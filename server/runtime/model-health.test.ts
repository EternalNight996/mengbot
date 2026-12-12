// server/runtime/model-health.test.ts
// 网关级健康信号：模型级隔离、熔断冷却、首字延迟、免费额度与订阅余额。
import { describe, expect, it } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { createModelHealth } from "./model-health.ts";

const THREAD = "thread-1";
const MODEL: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const OTHER: ModelSelection = { instanceId: "claude", model: "claude-haiku-4-5" };

function makeClock(start = 1_000_000) {
  let at = start;
  return { now: () => at, set: (value: number) => { at = value; }, advance: (ms: number) => { at += ms; } };
}

function event(at: number, fields: Record<string, unknown>): RuntimeEvent {
  return {
    eventId: `e-${at}-${String(fields.type)}`,
    provider: "claudeAgent",
    threadId: THREAD,
    createdAt: new Date(at).toISOString(),
    ...fields,
  } as unknown as RuntimeEvent;
}

function setup() {
  const clock = makeClock();
  const health = createModelHealth({ now: clock.now });
  const observe = (selection: ModelSelection, fields: Record<string, unknown>, at = clock.now()) =>
    health.observeRuntimeEvent(event(at, fields), () => selection, () => "subscription");
  return { clock, health, observe };
}

describe("模型级隔离与熔断", () => {
  it("一个模型连续失败 3 次只冷却它自己，同厂商另一个模型不受影响", () => {
    const { health, observe } = setup();
    for (let i = 0; i < 3; i++) observe(MODEL, { type: "turn.completed", ok: false });

    const failed = health.signal(MODEL.instanceId, MODEL.model)!;
    expect(failed.consecutiveFailures).toBe(3);
    expect(failed.circuitOpenUntilMs).toBeGreaterThan(0);
    expect(failed.failureRate).toBe(1);
    expect(health.signal(OTHER.instanceId, OTHER.model)).toBeUndefined();
  });

  it("冷却期过后自动恢复；一次成功把连续失败清零", () => {
    const { clock, health, observe } = setup();
    for (let i = 0; i < 3; i++) observe(MODEL, { type: "turn.completed", ok: false });
    clock.advance(10 * 60_000 + 1);
    expect(health.signal(MODEL.instanceId, MODEL.model)?.circuitOpenUntilMs).toBeNull();

    observe(MODEL, { type: "turn.completed", ok: true });
    const recovered = health.signal(MODEL.instanceId, MODEL.model)!;
    expect(recovered.consecutiveFailures).toBe(0);
    expect(recovered.failureRate).toBeCloseTo(3 / 4);
  });

  it("runtime.error 的 terminal/setup 失败也计入该模型", () => {
    const { health, observe } = setup();
    observe(MODEL, { type: "runtime.error", message: "boom", terminal: true });
    expect(health.signal(MODEL.instanceId, MODEL.model)?.failureRate).toBe(1);
  });
});

describe("首字延迟（P50）", () => {
  it("按 turn.started → 第一条 content.delta 计时，只记当前模型", () => {
    const { clock, health, observe } = setup();
    const start = clock.now();
    observe(MODEL, { type: "turn.started" }, start);
    clock.advance(1_200);
    observe(MODEL, { type: "content.delta", streamKind: "assistant_text", delta: "hi" }, clock.now());
    clock.advance(800);
    observe(MODEL, { type: "turn.completed", ok: true }, clock.now());

    expect(health.signal(MODEL.instanceId, MODEL.model)?.latencyP50Ms).toBe(1_200);
    expect(health.signal(OTHER.instanceId, OTHER.model)).toBeUndefined();
  });

  it("同一回合的第二条 delta 不重复计时；没有 delta 的回合不产生延迟样本", () => {
    const { clock, health, observe } = setup();
    observe(MODEL, { type: "turn.started" });
    clock.advance(300);
    observe(MODEL, { type: "content.delta", streamKind: "assistant_text", delta: "a" });
    clock.advance(2_000);
    observe(MODEL, { type: "content.delta", streamKind: "assistant_text", delta: "b" });
    observe(MODEL, { type: "turn.completed", ok: true });

    observe(OTHER, { type: "turn.started" });
    clock.advance(500);
    observe(OTHER, { type: "turn.completed", ok: true });

    expect(health.signal(MODEL.instanceId, MODEL.model)?.latencyP50Ms).toBe(300);
    expect(health.signal(OTHER.instanceId, OTHER.model)?.latencyP50Ms).toBeNull();
  });
});

describe("额度耗尽信号", () => {
  it("免费模型额度失败只标记它自己，不碰同厂商其他免费/付费模型", () => {
    const { clock, health } = setup();
    const free: ModelSelection = { instanceId: "openrouter", model: "qwen:free" };
    const otherFree: ModelSelection = { instanceId: "openrouter", model: "llama:free" };
    health.observeRuntimeEvent(
      event(clock.now(), { type: "turn.completed", ok: false, stopReason: "quota" }),
      () => free,
      () => "metered",
    );

    expect(health.signal(free.instanceId, free.model)?.freeQuotaExhausted).toBe(true);
    expect(health.signal(otherFree.instanceId, otherFree.model)).toBeUndefined();

    clock.advance(60 * 60_000 + 1);
    expect(health.signal(free.instanceId, free.model)?.freeQuotaExhausted).toBeFalsy();
  });

  it("订阅实例的 engine 额度失败标记整个实例，成功后解除", () => {
    const { health, observe } = setup();
    observe(MODEL, { type: "runtime.error", message: "usage limit", terminal: true, limit: "engine" });
    expect(health.signal(MODEL.instanceId, MODEL.model)?.balancePercent).toBe(0);
    expect(health.signal(OTHER.instanceId, OTHER.model)?.balancePercent).toBe(0);

    observe(MODEL, { type: "turn.completed", ok: true });
    expect(health.signal(MODEL.instanceId, MODEL.model)?.balancePercent).toBeUndefined();
    expect(health.signal(OTHER.instanceId, OTHER.model)).toBeUndefined();
  });

  it("单模型额度失败只标记该模型", () => {
    const { health, observe } = setup();
    observe(MODEL, { type: "runtime.error", message: "model limit", terminal: true, limit: "model" });
    expect(health.signal(MODEL.instanceId, MODEL.model)?.balancePercent).toBe(0);
    expect(health.signal(OTHER.instanceId, OTHER.model)).toBeUndefined();
  });

  it("按量实例的 402 不算订阅余额耗尽", () => {
    const { health } = setup();
    health.observeRuntimeEvent(
      event(1_000_000, { type: "runtime.error", message: "payment required", terminal: true, limit: "engine" }),
      () => MODEL,
      () => "metered",
    );
    expect(health.signal(MODEL.instanceId, MODEL.model)?.balancePercent).toBeUndefined();
  });
});
