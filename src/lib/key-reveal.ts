// Whether this window can show a saved key, and how. Only the desktop app can: main holds the OS-encrypted copy, and
// the value comes back only after the person proves they own the Cloud account with its password.

export type RevealGate = "ready" | "need-sign-in" | "unsupported";

/** The answer a click on the eye gets before any password is asked for. */
export async function keyRevealGate(): Promise<RevealGate> {
  if (!window.ogb?.revealCredential) return "unsupported";
  const bridge = window.ogb.cloudAccount;
  if (!bridge?.state) return "need-sign-in";
  try {
    const state = await bridge.state();
    return state?.status === "connected" ? "ready" : "need-sign-in";
  } catch {
    return "need-sign-in";
  }
}

/** Reads one saved key back through main. Rejects with main's readable reason (wrong password, no sign-in, not stored). */
export async function revealSavedKey(slot: string, password: string): Promise<string> {
  const reveal = window.ogb?.revealCredential;
  if (!reveal) throw new Error("Only the MengBot desktop app can show a saved key.");
  const value = await reveal(slot, password);
  if (typeof value !== "string" || !value) throw new Error("No key came back. Save it again, then view it.");
  return value;
}
