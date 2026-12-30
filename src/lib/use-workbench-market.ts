// Shared browser read of the host-authoritative official workbench market shelf.
//
// The Workbenches tab and the app market's default page both show this same answer. The hook only
// reads `/api/workbenches/market` (through the workbench-market client); it never invents an item
// and keeps loading, unavailable and failed answers distinct instead of presenting them as empty.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchWorkbenchMarket,
  isWorkbenchMarketUnavailable,
  workbenchMarketErrorMessage,
  type WorkbenchMarketItem,
} from "./workbench-market";

export type WorkbenchMarketState =
  | { status: "loading" }
  | { status: "ready"; items: WorkbenchMarketItem[] }
  | { status: "unavailable" }
  | { status: "error"; message: string };

export interface WorkbenchMarketView {
  market: WorkbenchMarketState;
  /** Reads the shelf again; the previous answer is replaced only by the host's next answer. */
  reload: () => Promise<void>;
}

export function useWorkbenchMarket(): WorkbenchMarketView {
  const [market, setMarket] = useState<WorkbenchMarketState>({ status: "loading" });
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const reload = useCallback(async (): Promise<void> => {
    if (!mountedRef.current) return;
    setMarket({ status: "loading" });
    try {
      const answer = await fetchWorkbenchMarket();
      if (!mountedRef.current) return;
      setMarket(answer.available ? { status: "ready", items: answer.workbenches } : { status: "unavailable" });
    } catch (error) {
      if (!mountedRef.current) return;
      setMarket(isWorkbenchMarketUnavailable(error)
        ? { status: "unavailable" }
        : { status: "error", message: workbenchMarketErrorMessage(error) });
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  return { market, reload };
}
