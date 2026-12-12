import test from "node:test";
import assert from "node:assert/strict";
import { MICRO_PER_POINT, nanoUsdToMicroPoints, fenToMicroPoints, balanceOf, refundableMicro, spendDeltaMicro, microPointsToPoints } from "./ledger.mjs";

test("¥1 = 100 点 = 100 万微点", () => {
  assert.equal(fenToMicroPoints(100), 100 * MICRO_PER_POINT);
  assert.equal(microPointsToPoints(fenToMicroPoints(100)), 100);
});

test("网关 1 美元成本 ≈ 720 点", () => {
  // 1e9 纳美元 = 1 美元 = 7.2 元 = 720 点
  assert.equal(nanoUsdToMicroPoints(1e9), 720 * MICRO_PER_POINT);
  assert.equal(nanoUsdToMicroPoints(0), 0);
});

test("余额是账本之和", () => {
  const entries = [
    { kind: "topup", delta_micro: 30_000_000 },
    { kind: "spend", delta_micro: -1_200_000 },
  ];
  assert.equal(balanceOf(entries), 28_800_000);
});

test("退款只能退回未消费的自充部分，赠送不退", () => {
  const entries = [
    { kind: "topup", delta_micro: 30_000_000 },
    { kind: "grant", delta_micro: 5_000_000 },
    { kind: "spend", delta_micro: -10_000_000 },
  ];
  // 余额 2500 万微点，全部是自充剩下的（赠送 500 万已被消费掉）→ 可退 2500 万
  assert.equal(refundableMicro(entries), 25_000_000);
});

test("赠送额度没花完时不计入可退", () => {
  const entries = [
    { kind: "topup", delta_micro: 30_000_000 },
    { kind: "grant", delta_micro: 5_000_000 },
    { kind: "spend", delta_micro: -1_000_000 },
  ];
  // 余额 3400 万，其中 400 万赠送未花 → 可退 3000 万（自充全额）
  assert.equal(refundableMicro(entries), 30_000_000);
});

test("退款不会超过余额", () => {
  const entries = [{ kind: "topup", delta_micro: 10_000_000 }, { kind: "spend", delta_micro: -9_000_000 }];
  assert.equal(refundableMicro(entries), 1_000_000);
});

test("结算只扣累计成本的增量", () => {
  assert.equal(spendDeltaMicro(0, 1e9), 720 * MICRO_PER_POINT);
  assert.equal(spendDeltaMicro(1e9, 1e9), 0);
  assert.equal(spendDeltaMicro(2e9, 1e9), 0);
});
