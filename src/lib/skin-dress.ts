import { useSyncExternalStore } from "react";

import type { BotBodyId } from "../../shared/bot-body";
import type { MengColor } from "@/lib/mascot";

/**
 * The "dress my bots up" switch every skin shares: one localStorage choice, one
 * `data-skin` observer, one storage listener. Halloween and Dreamy each get their
 * own key and body list, but the behaviour is the same, so it lives here once.
 */
export type SkinDressSpec = {
  /** The localStorage key that remembers this skin's dress-up switch. */
  key: string;
  /** The `data-skin` value the switch belongs to. */
  skin: string;
  /** Whether a body id belongs to this skin's catalog. */
  isSkinBody: (value: unknown) => boolean;
  /** The body a bot colour wears while dressed. */
  costumeFor: (color: Exclude<MengColor, "silver" | "chrome">) => BotBodyId;
};

export type SkinDress = {
  key: string;
  readDressUp: () => boolean;
  setDressUp: (enabled: boolean) => void;
  useDressUp: () => boolean;
  /** True while this skin is on and the bots are dressed for it. */
  useDressed: () => boolean;
  /** True while this skin is the one the window wears. */
  useActive: () => boolean;
  wornBody: (body: BotBodyId | null | undefined, color: MengColor, dressed: boolean) => BotBodyId | undefined;
};

export function createSkinDress(spec: SkinDressSpec): SkinDress {
  let sessionChoice: boolean | undefined;
  const listeners = new Set<() => void>();
  let skinObserver: MutationObserver | undefined;

  function storage(): Storage | undefined {
    try {
      return globalThis.localStorage;
    } catch {
      return undefined;
    }
  }

  function readDressUp(): boolean {
    if (sessionChoice !== undefined) return sessionChoice;
    try {
      return storage()?.getItem(spec.key) !== "0";
    } catch {
      return true;
    }
  }

  function readActive(): boolean {
    if (typeof document === "undefined") return false;
    return document.documentElement.dataset.skin === spec.skin;
  }

  function readDressed(): boolean {
    return readActive() && readDressUp();
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  function onStorage(event: StorageEvent) {
    if (event.key !== spec.key && event.key !== null) return;
    if (event.storageArea && event.storageArea !== storage()) return;
    sessionChoice = undefined;
    notify();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") {
      window.addEventListener("storage", onStorage);
      if (typeof MutationObserver !== "undefined") {
        skinObserver = new MutationObserver(notify);
        skinObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
      }
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") {
        window.removeEventListener("storage", onStorage);
        skinObserver?.disconnect();
        skinObserver = undefined;
      }
    };
  }

  function setDressUp(enabled: boolean): void {
    sessionChoice = enabled;
    try {
      storage()?.setItem(spec.key, enabled ? "1" : "0");
    } catch {
    }
    notify();
  }

  function useDressUp(): boolean {
    return useSyncExternalStore(subscribe, readDressUp, readDressUp);
  }

  function useDressed(): boolean {
    return useSyncExternalStore(subscribe, readDressed, () => false);
  }

  function useActive(): boolean {
    return useSyncExternalStore(subscribe, readActive, () => false);
  }

  /** The body a bot shows: its own, or its colour's costume while dressed up. A body it already wears is kept. */
  function wornBody(body: BotBodyId | null | undefined, color: MengColor, dressed: boolean): BotBodyId | undefined {
    if (!dressed || spec.isSkinBody(body) || color === "silver" || color === "chrome") return body ?? undefined;
    return spec.costumeFor(color);
  }

  return { key: spec.key, readDressUp, setDressUp, useDressUp, useDressed, useActive, wornBody };
}
