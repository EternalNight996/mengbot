import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  BROWSER_SIGN_IN_FAILED, previewBrowserSignIn, readSessionState, SERVICE_TRUST_REASON, takeBrowserSignInFromLocation, takePairingCodeFromLocation, takeInvitedEmailFromLocation,
} from "./lib/session";
import { bootstrapBrand, productName } from "./lib/brand";
import { installTouchClickBridge } from "./lib/touch-click-bridge";
import { installStandaloneProbe } from "./lib/standalone-probe";
import { loadPageLanguage } from "./lib/language-preference";
import { applySkinChoice, readSkinChoice } from "./lib/skins";
import { applyChatWidth, readChatWidth } from "./lib/chat-width";
import { applyFont, readFont } from "./lib/fonts";
import { settleAdvancedModeDefault } from "./lib/interface-mode";
import { BrowserSignInPage } from "./pair/BrowserSignInPage";
import { PairPage } from "./pair/PairPage";
import { HomeScreen, SignedOutAtHome } from "./components/HomeScreen";
import { PageBoundary } from "./components/PageBoundary";
import { InstallPrompt } from "./components/InstallPrompt";
import { endedBeforeReload, forgetEndedSession, SESSION_ENDED_REASON } from "./lib/session-ended";
import "./styles.css";
import { startHardcodedZh } from "./lib/zh-hardcoded";
import { resolveReachableDomain } from "./lib/site-domain";

// Before first paint; settleAdvancedModeDefault must run before applySkin writes mengbot-skin.
settleAdvancedModeDefault();
// Off the critical path: when the official domain stops answering, the stand-by
// one is remembered for the next launch rather than delaying the first paint.
void resolveReachableDomain();
applySkinChoice(readSkinChoice());
applyFont(readFont());
applyChatWidth(readChatWidth());

// The app is its own chunk, loaded only once the session says this browser is signed in: an unauthenticated phone gets
// the small sign-in page instead of downloading the whole app. A failed fetch renders as a throw, so PageBoundary reloads.
const loadApp = () => import("./App").catch((error: unknown) => ({ default: (): never => { throw error; } }));

async function chooseRoot(): Promise<React.ReactNode> {
  const home = window.ogb?.home;
  if (location.pathname === "/home" && home) return <HomeScreen bridge={home} manage={window.ogb?.cloudPlan?.manage} />;
  if (location.pathname === "/pair") {
    const signIn = takeBrowserSignInFromLocation();
    if (signIn) {
      const preview = await previewBrowserSignIn(signIn);
      return preview ? <BrowserSignInPage credential={signIn} owner={preview.owner} /> : <PairPage initialCode={null} reason={BROWSER_SIGN_IN_FAILED} />;
    }
    return <PairPage initialCode={takePairingCodeFromLocation()} initialEmail={takeInvitedEmailFromLocation()} />;
  }
  const session = await readSessionState();
  // The desktop app is not a paired device: its local server trusts the owner, so a probe that comes back
  // unauthenticated there means "not signed in to Cloud", never "this computer must pair". Rendering the
  // pairing page here is what made a factory reset open on "enter the pairing code".
  const desktopShell = Boolean(window.ogb?.workspaces);
  if (session.kind === "unauthenticated" && !desktopShell) {
    const pair = <PairPage initialCode={null} reason={endedBeforeReload() ? SESSION_ENDED_REASON : session.error} />;
    return home ? <SignedOutAtHome bridge={home} fallback={pair} /> : pair;
  }
  forgetEndedSession();
  if (session.kind === "loopback" && session.trust === "service") return <PairPage initialCode={null} reason={SERVICE_TRUST_REASON} />;
  if (location.pathname === "/desktop-viewer") {
    const { DesktopViewer } = await import("./components/DesktopViewer");
    return <DesktopViewer />;
  }
  const { default: App } = await loadApp();
  return <App />;
}

// A shell that delivers touch but no click leaves every button dead; the bridge only acts when the
// browser's own click never arrives.
installTouchClickBridge();
// Only inside a home-screen icon: report what a tap actually reaches, because that window has no address bar.
installStandaloneProbe();

// The window is named before the brand file is asked for: the answer only ever renames it.
document.title = productName();
const language = loadPageLanguage();
void Promise.all([bootstrapBrand(), chooseRoot(), language]).then(([, root]) => {
  createRoot(document.getElementById("root")!).render(<StrictMode><PageBoundary>{root}</PageBoundary><InstallPrompt /></StrictMode>);
  (window as unknown as { __mengbotBootReady?: () => void }).__mengbotBootReady?.();
  // Once the language is settled: a Chinese session fetches the hardcoded-string pack as its own chunk, and an English
  // one never does, so the launch bundle carries no Chinese pack at all.
  void language.then(() => startHardcodedZh());
  // Installable on phones: the shell is cached, while the API and SSE stay on the network (public/sw.js).
  // Registered here, not on the load event: the app chunk may already be past load by the time this runs.
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }
});