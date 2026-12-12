// Read before main.tsx's first-paint writes: applySkin stamps mengbot-skin on every boot.
const DRAFT_PREFIX = "mengbot-draft:";
const PRIOR_RUN_KEYS = ["mengbot-skin", "mengbot-installed", "mengbot-email-gate", "mengbot-drafts", "mengbot-show-threads"];

type PriorRunStorage = Pick<Storage, "getItem"> & Partial<Pick<Storage, "length" | "key">>;

export function hasPriorRun(store: PriorRunStorage | undefined): boolean {
  try {
    if (PRIOR_RUN_KEYS.some((key) => store?.getItem(key) != null)) return true;
    if (store && typeof store.length === "number" && typeof store.key === "function") {
      for (let index = 0; index < store.length; index += 1) {
        if (store.key(index)?.startsWith(DRAFT_PREFIX)) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}
