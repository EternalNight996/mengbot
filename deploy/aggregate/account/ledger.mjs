// 点数账本：纯函数，便于测试；金额单位「微点」（1 点 = 10000 微点 = ¥0.01）
export const MICRO_PER_POINT = 10_000;
export const POINT_CNY = 0.01;
export const USD_CNY = 7.2;

/** 网关成本（纳美元）→ 微点。按 ¥0.01/点 与汇率折算，四舍五入到微点。 */
export function nanoUsdToMicroPoints(nanoUsd, { usdCny = USD_CNY, pointCny = POINT_CNY } = {}) {
  const usd = Number(nanoUsd) / 1e9;
  const cny = usd * usdCny;
  const points = cny / pointCny;
  return Math.round(points * MICRO_PER_POINT);
}

/** 人民币分 → 微点。（¥30 = 3000 分 = 3000 点 = 30,000,000 微点） */
export function fenToMicroPoints(fen) {
  const cny = Number(fen) / 100;
  return Math.round((cny / POINT_CNY) * MICRO_PER_POINT);
}

export function microPointsToPoints(micro) {
  return Math.round(Number(micro)) / MICRO_PER_POINT;
}

export function formatPoints(micro) {
  return microPointsToPoints(micro).toFixed(2);
}

/** 余额 = 账本之和；任何写入后都必须成立。 */
export function balanceOf(entries) {
  return entries.reduce((sum, entry) => sum + Number(entry.delta_micro ?? 0), 0);
}

/** 退款上限：只能退「自己充进来、且没被消费掉」的部分；赠送额度不退（按先花赠送的规则）。 */
export function refundableMicro(entries) {
  const sum = (kind) => entries.filter((e) => e.kind === kind).reduce((s, e) => s + Math.abs(Number(e.delta_micro)), 0);
  const topup = sum("topup");
  const refunded = sum("refund");
  const granted = sum("grant");
  const spent = sum("spend");
  const unusedGrant = Math.max(0, granted - spent);          // 赠送先被消费，剩下的不可退
  const cashLeft = Math.max(0, balanceOf(entries) - unusedGrant);
  return Math.max(0, Math.min(cashLeft, topup - refunded));
}

/** 结算差额：只用「网关累计成本」的增量，避免重复扣费。 */
export function spendDeltaMicro(lastCostNanoUsd, currentCostNanoUsd) {
  const delta = Number(currentCostNanoUsd) - Number(lastCostNanoUsd);
  return delta > 0 ? nanoUsdToMicroPoints(delta) : 0;
}
