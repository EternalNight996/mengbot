import { useEffect } from "react";
import { t } from "@/lib/i18n";
import { showToast } from "@/lib/toast";

/** The Cloud account landing, wherever the person signed in from: one box in the middle says so, and only when a
 * status the app had already seen changes to connected (never on a plain start). */
export function CloudSignInNotice() {
  useEffect(() => {
    const bridge = window.ogb?.cloudAccount;
    if (!bridge) return;
    let known: string | null = null;
    const off = bridge.onState((next) => {
      if (known !== null && next.status === "connected" && known !== "connected") showToast(t("cloudAccount.signedIn"));
      known = next.status;
    });
    void bridge.state().then((next) => { if (known === null) known = next.status; }).catch(() => {});
    return off;
  }, []);
  return null;
}
