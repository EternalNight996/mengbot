import { describe, expect, it } from "vitest";

import { DREAMY_DRESS_KEY, readDreamyDressUp, setDreamyDressUp, wornDreamyBody } from "./dreamy-dress";

describe("Dreamy dress-up", () => {
  it("leaves bots alone unless dressed", () => {
    expect(wornDreamyBody("star", "orange", false)).toBe("star");
    expect(wornDreamyBody(null, "orange", false)).toBeUndefined();
  });

  it("puts each colour in its Dreamy body while dressed", () => {
    expect(wornDreamyBody("cursor", "orange", true)).toBe("star");
    expect(wornDreamyBody(undefined, "purple", true)).toBe("cloud");
    expect(wornDreamyBody("cursor", "teal", true)).toBe("jelly");
  });

  it("leaves a silver bot in its own body while dressed", () => {
    expect(wornDreamyBody("cursor", "silver", true)).toBe("cursor");
    expect(wornDreamyBody(undefined, "silver", true)).toBeUndefined();
    expect(wornDreamyBody("cursor", "chrome", true)).toBe("cursor");
  });

  it("keeps a Dreamy body the bot already chose", () => {
    expect(wornDreamyBody("blackhole", "orange", true)).toBe("blackhole");
  });

  it("starts on, and remembers being switched off under its own key", () => {
    const store = new Map<string, string>();
    const local = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
    try {
      expect(DREAMY_DRESS_KEY).toBe("mengbot-dreamy-dress");
      expect(readDreamyDressUp()).toBe(true);
      setDreamyDressUp(false);
      expect(store.get(DREAMY_DRESS_KEY)).toBe("0");
      expect(readDreamyDressUp()).toBe(false);
      setDreamyDressUp(true);
      expect(readDreamyDressUp()).toBe(true);
    } finally {
      if (previous) Object.defineProperty(globalThis, "localStorage", previous);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });
});
