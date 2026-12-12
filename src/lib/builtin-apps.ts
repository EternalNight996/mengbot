// The pages this build ships as apps of its own: listed in the market's Apps tab beside the market's
// connectors, opened in the window instead of installed from anywhere. One place for the list so the
// market card and the sidebar row can never name the same page differently.
import { MALL_WEB_PANEL_ID } from "./web-panels";
import { readSiteDomain } from "./site-domain";

/** An app that is already here: no install, no account, no network beyond the page it frames. */
export interface BuiltinApp {
  /** Stable id for the card's DOM hooks and tests. */
  id: string;
  /** The name a person reads; a proper noun, so it stays untranslated. */
  title: string;
  /** The line under the name: where it points, in a form that reads the same in every language. */
  detail: string;
  /** The in-app web panel opening it (lib/web-panels.ts). */
  panelId: string;
}

export const BUILTIN_APPS: readonly BuiltinApp[] = [
  {
    id: "prompt-mall",
    title: "开箱商城",
    detail: `prompt.${readSiteDomain()}`,
    panelId: MALL_WEB_PANEL_ID,
  },
];
