/**
 * 手机端的「左边缘右滑返回」。
 *
 * iOS 原生 App 有系统级边缘返回手势，浏览器里没有，所以自己判：
 * 从左边缘 24px 内起手、横向位移大于纵向位移的 1.5 倍、滑过 72px 才算返回。
 * 判据抽成纯函数，好在单测里把误触的几种情况钉住。
 */
export const EDGE_ZONE = 24;
export const BACK_DISTANCE = 72;
export const VERTICAL_RATIO = 1.5;

export type EdgeSwipeIntent = "ignore" | "track" | "back";

/** A pointer that may start an edge swipe: a finger at the left edge, never the mouse. The start has no movement
 * yet, so it must be judged on where it landed — passing "dx: 0" through edgeSwipeIntent would read as a leftward
 * swipe and reject every touch before it ever tracks. */
export function edgeSwipeStart(input: { startX: number; pointerType: string }): boolean {
  if (input.pointerType === "mouse") return false;
  return input.startX <= EDGE_ZONE;
}

export function edgeSwipeIntent(input: {
  startX: number;
  dx: number;
  dy: number;
  pointerType: string;
}): EdgeSwipeIntent {
  // 鼠标不参与：桌面拖选、滚动条都会误触。
  if (input.pointerType === "mouse") return "ignore";
  // 起手必须贴着左边缘。
  if (input.startX > EDGE_ZONE) return "ignore";
  // 竖着滑是滚消息，不是返回。
  if (Math.abs(input.dy) > Math.abs(input.dx) * VERTICAL_RATIO) return "ignore";
  // 往回划（往右又划回来）不算。
  if (input.dx <= 0) return "ignore";
  return input.dx >= BACK_DISTANCE ? "back" : "track";
}
