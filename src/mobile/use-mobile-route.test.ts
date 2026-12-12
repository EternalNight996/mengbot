// @vitest-environment happy-dom
// A chat opened from a deep link has no history entry of ours to pop: Back must strip the parameter, not leave the app.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { usePhoneRoute } from "./use-mobile-route";

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let route: ReturnType<typeof usePhoneRoute>;

function Harness({ enabled }: { enabled: boolean }) {
  route = usePhoneRoute(enabled);
  return null;
}

/** Mounts the hook at the given address, the way a page load would. */
const mountAt = (search: string, enabled = true) => {
  window.history.replaceState(null, "", `/${search}`);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(Harness, { enabled })));
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  window.history.replaceState(null, "", "/");
});

describe("the phone route's back", () => {
  it("leaves a deep-linked chat in the app, back on the list", () => {
    mountAt("?chat=scout&mention=m1");
    expect(route.chatId).toBe("scout");

    let handled = false;
    act(() => { handled = route.back(); });

    expect(handled).toBe(true);
    expect(window.location.search).toBe("");
    expect(route.chatId).toBe(null);
    expect(window.location.pathname).toBe("/");
  });

  it("reports that it did not leave a chat on the list, so the caller can open the list itself", () => {
    mountAt("");
    expect(route.chatId).toBe(null);

    let handled = true;
    act(() => { handled = route.back(); });

    expect(handled).toBe(false);
    expect(window.location.search).toBe("");
    expect(route.chatId).toBe(null);
  });

  it("stays put on the desktop, where the route is off", () => {
    mountAt("?chat=scout", false);

    act(() => route.back());

    expect(window.location.search).toBe("?chat=scout");
  });
});
