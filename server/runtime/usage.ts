// server/runtime/usage.ts
// 用量计量、价格与计划配额。
import { type PriceList, writtenPriceList } from "../prices.ts";
import { entitled } from "../enterprise.ts";
import { cfg } from "./context.ts";
import { readPlanCaps } from "../cloud/cloud-entitlement.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { GroupUsageReader } from "../group/group-thread-usage.ts";
import { createTraceRecorder } from "../usage-trace/recorder.ts";

export function operatorPrices(): PriceList | null {
  if (!entitled("billing")) return null;
  return writtenPriceList(cfg.billing?.prices);
}

export const MAX_ATTACHED_FILES_PER_TURN = 10;

export const MAX_ROOM_POSTS_PER_TURN = 3;

export const MAX_CREATED_BOTS_PER_TURN = 4;

export const turnPromptBytes = new Map<string, { stable: number; volatile: number }>();

export const planCaps = () => readPlanCaps(DATA_DIR);

export const groupUsageReader = new GroupUsageReader(DATA_DIR);

export const turnUsage = new Map<string, { input: number; output: number; cachedInput?: number }>();

export const usageTrace = createTraceRecorder({ dataDir: DATA_DIR });

export function usageAccountingEnabled(config: AppConfig): boolean {
  return config.features?.usageAccounting !== false;
}
