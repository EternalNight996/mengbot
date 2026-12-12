// server/runtime/env.ts
// 只依赖环境变量的最小常量层：被 context.ts 与 state.ts 同时引用，避免两者循环 import。
export const DESKTOP_MANAGED = process.env.MB_DESKTOP_PARENT === "1";
