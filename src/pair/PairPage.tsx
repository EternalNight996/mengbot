import { useEffect, useRef, useState } from "react";
import { DesktopWorkspaceSwitcher } from "../components/DesktopWorkspaceSwitcher";
import { productName } from "../lib/brand";
import { activeLocale, loadLocale } from "../lib/i18n";
import { setLanguageChoice } from "../lib/language-preference";
import { pairCopy } from "./pair-copy";

import {
  defaultDeviceLabel,
  isConnected,
  newAttemptId,
  pairWithCode,
  pollDeviceSignIn,
  registerAccount,
  resetAccountPassword,
  startDeviceSignIn,
  type DeviceSignInStart,
  readSessionState,
  reasonWorthShowing,
  signInWithPassword,
  startEmailSignIn,
  verifyEmailSignIn,
  type EnvironmentDescriptor,
  type SessionState,
} from "../lib/session";
import { pairedDestination } from "../lib/phone-pairing";
import { accountCenterUrl } from "../../shared/account-endpoints.mjs";

const input = "mt-1 h-[46px] w-full rounded-[11px] border border-[#d5cdbb] bg-white px-3 text-[14px] text-[#171b19] outline-none transition-colors focus:border-[#176b52] focus:ring-2 focus:ring-[#176b52]/15";
const button = "mt-5 h-[46px] w-full rounded-[11px] bg-[#176b52] px-4 text-[14px] font-semibold text-white transition-colors disabled:opacity-50";
const fieldLabel = "mt-4 block text-[12px] font-medium text-[#5d655f]";

/** Only the desktop app pairs from a link at once; a browser asks, so a sent link cannot sign it in unseen. */
export function pairsAutomatically(initialCode: string | null, desktop = typeof window !== "undefined" && Boolean(window.ogb?.workspaces)): boolean {
  return Boolean(initialCode) && desktop;
}

export function pairIntro({ mode, sent, email, cloudHome }: { mode: "device" | "password" | "email" | "code" | null; sent: boolean; email: string; cloudHome: boolean }): string {
  return pairCopy().intro({ mode, sent, email, cloudHome });
}

export function pairTitle(environment: EnvironmentDescriptor | null, mode: "device" | "password" | "email" | "code" | null): string {
  if (environment?.capabilities.cloudTeam) return environment.label;
  if (environment?.capabilities.cloudHome) return pairCopy().myCloud;
  return pairCopy().title(mode === "code" || mode === null ? "code" : "email", environment?.label ?? `this ${productName()}`);
}

export function PairPage({ initialCode, initialEmail = null, reason }: { initialCode: string | null; initialEmail?: string | null; reason?: string }) {
  const [code, setCode] = useState(initialCode ?? "");
  const [label, setLabel] = useState(defaultDeviceLabel());
  const [environment, setEnvironment] = useState<EnvironmentDescriptor | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One attempt id per tab: a reload (or WeChat's preview then the real open) must replay the same exchange
  // instead of presenting the consumed one-time code as a new, expired one.
  const [attemptId, setAttemptId] = useState(() => {
    try {
      const key = "mengbot-pair-attempt";
      const saved = sessionStorage.getItem(key);
      if (saved) return saved;
      const created = newAttemptId();
      sessionStorage.setItem(key, created);
      return created;
    } catch {
      return newAttemptId();
    }
  });
  const [mode, setMode] = useState<"device" | "password" | "email" | "code" | "reset" | "register" | null>(initialCode ? "code" : null);
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [device, setDevice] = useState<DeviceSignInStart | null>(null);
  const [devicePending, setDevicePending] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceNonce, setDeviceNonce] = useState(0);
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [registerCode, setRegisterCode] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerSent, setRegisterSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [opening, setOpening] = useState(() => pairsAutomatically(initialCode));
  const [, setLanguageTick] = useState(0);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const copy = pairCopy();

  useEffect(() => {
    if (!opening || !initialCode) return;
    let active = true;
    void pairWithCode({ code: initialCode, label, attemptId }).then((result) => {
      if (!active) return;
      if (result.ok) { location.replace(pairedDestination(location.search)); return; }
      setOpening(false);
      setError(result.error);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void fetch("/.well-known/mengbot/environment")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: EnvironmentDescriptor | null) => {
        setEnvironment(d);
        setMode((current) => current ?? (d?.capabilities.passwordSignIn ? "password" : d?.capabilities.deviceSignIn ? "device" : d?.capabilities.emailSignIn ? "email" : "code"));
      })
      .catch(() => {
        setEnvironment(null);
        setMode((current) => current ?? "code");
      });
    void readSessionState().then(setSession);
  }, []);

  const connected = isConnected(session);
  const emailOffered = environment?.capabilities.emailSignIn === true;
  const passwordOffered = environment?.capabilities.passwordSignIn === true;
  const deviceOffered = environment?.capabilities.deviceSignIn === true;
  const cloudHome = environment?.capabilities.cloudHome === true;

  function switchLanguage() {
    const next = activeLocale().toLowerCase().startsWith("zh") ? "en" : "zh";
    setLanguageChoice(next);
    void loadLocale(next).then(() => setLanguageTick((tick) => tick + 1));
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await pairWithCode({ code, label, attemptId });
    setBusy(false);
    if (result.ok) {
      location.replace(pairedDestination(location.search));
      return;
    }
    setError(result.error);
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = sent ? await verifyEmailSignIn({ email, code: otp, label }) : await startEmailSignIn(email);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (sent) {
      location.replace(pairedDestination(location.search));
      return;
    }
    setSent(true);
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await signInWithPassword({ email, password, label });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    location.replace(pairedDestination(location.search));
  }

  function switchMode(next: "device" | "password" | "email" | "code" | "reset" | "register") {
    setMode(next);
    setError(null);
    setNotice(null);
    // iOS only opens the keyboard for a focus that happens inside the tap. Switching to a form
    // and stopping there made the field look dead, so the tap that opens the form also lands in it.
    if (next === "password" || next === "email") requestAnimationFrame(() => emailRef.current?.focus());
  }

  /**
   * A tap inside the form that misses a control still has to reach a field. On a phone the tap often lands
   * on the card's padding or the caption; without this the page looks dead and the keyboard never appears.
   *
   * iOS opens the keyboard only for a focus that happens inside the touch itself, and it drops the keyboard
   * again if the press is cancelled — so this runs on touchstart (and click for a mouse) and never calls
   * preventDefault. Focusing on pointerdown and cancelling it was tried and does not survive on iOS.
   */
  function focusOnTap(event: React.SyntheticEvent<HTMLFormElement>, field: HTMLInputElement | null) {
    const node = event.target as HTMLElement | null;
    if (node?.closest("button, a, input, textarea, select, label, [role='button']")) return;
    field?.focus();
  }

  async function sendResetCode() {
    if (!email.includes("@")) { setError(pairCopy().email + "?"); return; }
    setBusy(true);
    setError(null);
    const result = await startEmailSignIn(email);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setResetSent(true);
  }

  async function sendRegisterCode() {
    if (!email.includes("@")) { setError(pairCopy().email + "?"); return; }
    setBusy(true);
    setError(null);
    const result = await startEmailSignIn(email);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setRegisterSent(true);
  }

  async function submitRegister(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await registerAccount({ email, code: registerCode, password: registerPassword });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    location.replace(pairedDestination(location.search));
  }

  async function submitReset(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await resetAccountPassword({ email, code: resetCode, password: resetPassword });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setMode("password");
    setPassword("");
    setResetCode("");
    setResetPassword("");
    setResetSent(false);
    setNotice(copy.resetDone);
  }

  // Client-synchronized sign-in: ask for a code once, then poll until the person approves it on a device that is
  // already signed in. The Cloud token is exchanged server-side; only a local session lands here.
  useEffect(() => {
    if (mode !== "device") return;
    let alive = true;
    let timer = 0;
    setDevice(null);
    setDevicePending(false);
    setDeviceError(null);
    const poll = (id: string, intervalMs: number) => {
      timer = window.setTimeout(() => {
        void pollDeviceSignIn(id).then((result) => {
          if (!alive) return;
          if ("pending" in result) { setDevicePending(true); poll(id, intervalMs); return; }
          if (result.ok) { location.replace(pairedDestination(location.search)); return; }
          setDevicePending(false);
          setDeviceError(result.error);
        });
      }, intervalMs);
    };
    void startDeviceSignIn().then((started) => {
      if (!alive) return;
      if (!started.ok) { setDeviceError(started.error); return; }
      setDevice(started.device);
      setDevicePending(true);
      poll(started.device.id, Math.max(2000, started.device.interval * 1000));
    });
    return () => { alive = false; window.clearTimeout(timer); };
  }, [mode, deviceNonce]);

  const accountMode = mode === "password" || mode === "email";
  const introMode = mode === "reset" || mode === "register" ? null : mode;
  // iOS home-screen web apps are known to skip the keyboard entirely (WebKit, still open on iOS 18). Nothing in
  // this page can force it, so when the page is running as an icon it says how to get in without typing here.
  const [standaloneMode] = useState(() => typeof window !== "undefined" && (
    window.matchMedia?.("(display-mode: standalone)").matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
  ));
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[#f6f3ea] px-4 py-10 text-[#171b19]">
      {standaloneMode ? (
        <p className="absolute inset-x-3 top-12 z-10 rounded-[10px] border border-[#e2d9c6] bg-[#fff8e6] px-3 py-2 text-[12px] leading-relaxed text-[#6b4b12]">
          主屏图标里 iOS 可能不弹键盘。请先用 Safari 打开本页登录，再点「分享 → 添加到主屏幕」，登录态会带过去，图标打开即是已登录状态。
        </p>
      ) : null}
      <div className="absolute left-3 top-3 max-w-[280px]"><DesktopWorkspaceSwitcher /></div>
      <div className="absolute right-3 top-3">
        <button type="button" onClick={switchLanguage} className="text-[12px] text-[#5d655f] underline">
          {copy.switchTo}
        </button>
      </div>
      <div className="w-full max-w-[420px] rounded-[20px] border border-[#e5dfd1] bg-[#fffdf8] p-6 shadow-[0_18px_50px_rgba(30,36,32,.07)] sm:p-8">
        {opening ? (
          <p role="status" className="text-[20px] font-semibold">{cloudHome ? copy.openingCloud : copy.connectingTo(environment?.label ?? `this ${productName()}`)}</p>
        ) : <>
        <div className="flex items-center gap-2.5">
          <img src="/app-icon-192.png" alt="" className="h-9 w-9 rounded-[11px] shadow-[0_8px_22px_rgba(23,107,82,.18)]" />
          <div className="leading-none">
            <div className="text-[15px] font-bold tracking-[0.2px]">MengBot</div>
            <div className="mt-1 text-[10px] font-semibold tracking-[0.26em] text-[#8a918b]">CLOUD</div>
          </div>
        </div>
        <h1 className="mt-6 text-[20px] font-semibold">{mode === "register" ? copy.registerHeading : mode === "reset" ? copy.resetHeading : accountMode ? copy.heading : pairTitle(environment, introMode)}</h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#5d655f]">
          {mode === "register" ? copy.registerSubtitle : mode === "reset" ? copy.resetSubtitle : accountMode ? copy.subtitle : null}
          {(mode === "code" || mode === "device") && environment && !cloudHome ? copy.versionOn(environment.version, environment.platform) : ""}
          {mode === "code" || mode === "device" ? pairIntro({ mode: introMode, sent, email, cloudHome }) : null}
        </p>
        {accountMode && passwordOffered && emailOffered ? (
          <div className="mt-5 grid grid-cols-2 gap-1 rounded-[11px] bg-[#f1ede3] p-1" role="tablist" aria-label={copy.heading}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "email"}
              onClick={() => switchMode("email")}
              className={"rounded-[9px] px-3 py-2 text-[13px] font-semibold transition-colors " + (mode === "email" ? "bg-[#fffdf8] text-[#171b19] shadow-sm" : "text-[#5d655f]")}
            >
              {copy.tabCode}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "password"}
              onClick={() => switchMode("password")}
              className={"rounded-[9px] px-3 py-2 text-[13px] font-semibold transition-colors " + (mode === "password" ? "bg-[#fffdf8] text-[#171b19] shadow-sm" : "text-[#5d655f]")}
            >
              {copy.tabPassword}
            </button>
          </div>
        ) : null}
        {reasonWorthShowing(reason) && !connected ? <p className="mt-3 text-[13px] text-[#5d655f]">{reasonWorthShowing(reason)}</p> : null}
        {error && cloudHome && initialCode ? <p className="mt-3 text-[13px] text-[#5d655f]">{copy.expiredLink}</p> : null}
        </>}
        {opening ? null : connected ? (
          <p className="mt-4 text-[14px]">
            {copy.alreadyConnected}{" "}
            <a href="/" className="text-[#176b52] underline">
              {copy.openApp}
            </a>
          </p>
        ) : mode === "device" ? (
          <div className="mt-4">
            {device ? (
              <>
                <div className="rounded-md border border-dashed border-[#176b52]/40 bg-white px-3 py-4 text-center text-[24px] font-semibold tracking-[0.18em] text-[#171b19]">
                  {device.userCode}
                </div>
                <a
                  href={device.verificationUri}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 block w-full rounded-md border border-[#d5cdbb] bg-white px-4 py-2 text-center text-[14px] font-medium text-[#171b19] hover:bg-[#faf7ef]"
                >
                  {copy.deviceOpen}
                </a>
                {deviceError ? <p className="mt-3 text-[13px] text-[#8d2e13]">{deviceError}</p> : null}
                {devicePending && !deviceError ? <p className="mt-3 text-[13px] text-[#5d655f]">{copy.deviceWaiting}</p> : null}
                <button type="button" onClick={() => setDeviceNonce((nonce) => nonce + 1)} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                  {copy.deviceRetry}
                </button>
              </>
            ) : deviceError ? (
              <p className="text-[13px] text-[#8d2e13]">{deviceError}</p>
            ) : (
              <p className="text-[13px] text-[#5d655f]">{copy.deviceWaiting}</p>
            )}
            <div className="mt-3 flex flex-col gap-2">
              <button type="button" onClick={() => switchMode("code")} className="w-full text-[13px] text-[#5d655f] underline">
                {copy.haveCode}
              </button>
            </div>
          </div>
        ) : mode === "password" ? (
          <form onSubmit={submitPassword} onTouchStart={(event) => focusOnTap(event, emailRef.current)} onClick={(event) => focusOnTap(event, emailRef.current)}>
            {/* The caption and the field share one label: the whole row is a tap target, which is what a
                thumb aims at on a phone, and a tap anywhere in it focuses the field. */}
            <label className="mt-4 block" htmlFor="signin-email">
              <span className={fieldLabel.replace("mt-4 ", "")}>{copy.email}</span>
              <input
                id="signin-email"
                ref={emailRef}
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(null); }}
                autoComplete="email"
                inputMode="email"
                enterKeyHint="next"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={input}
              />
            </label>
            <label className="mt-4 block" htmlFor="signin-password">
              <span className={fieldLabel.replace("mt-4 ", "")}>{copy.password}</span>
              <input
                id="signin-password"
                type="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }}
                autoComplete="current-password"
                enterKeyHint="go"
                spellCheck={false}
                className={input}
              />
            </label>
            {error ? <p className="mt-3 text-[13px] text-[#8d2e13]">{error}</p> : null}
            <button type="submit" disabled={busy || !email.includes("@") || password.length === 0} className={button}>
              {busy ? copy.signingIn : copy.signIn}
            </button>
            {notice ? <p className="mt-3 text-[13px] text-[#176b52]">{notice}</p> : null}
            <div className="mt-2 flex justify-end">
              <button type="button" onClick={() => { setMode("reset"); setError(null); setNotice(null); }} className="text-[12.5px] text-[#5d655f] underline">
                {copy.forgotPassword}
              </button>
            </div>
            {deviceOffered ? (
              <button type="button" onClick={() => switchMode("device")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.officialSignIn}
              </button>
            ) : null}
            <button type="button" onClick={() => switchMode("code")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
              {copy.haveCode}
            </button>
          </form>
        ) : mode === "email" ? (
          <form onSubmit={submitEmail} onTouchStart={(event) => focusOnTap(event, emailRef.current)} onClick={(event) => focusOnTap(event, emailRef.current)}>
            <label className="mt-4 block" htmlFor="signin-email">
              <span className={fieldLabel.replace("mt-4 ", "")}>{copy.email}</span>
              <input
                id="signin-email"
                ref={emailRef}
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSent(false);
                  setOtp("");
                }}
                autoComplete="email"
                inputMode="email"
                enterKeyHint="send"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={input}
              />
            </label>
            {sent ? (
              <>
                <label className={fieldLabel} htmlFor="signin-code">
                  {copy.emailCode}
                </label>
                <input
                  id="signin-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="12345678"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  spellCheck={false}
                  className={`${input} font-mono text-[15px] tracking-[0.12em]`}
                />
                <label className={fieldLabel} htmlFor="signin-label">
                  {copy.thisDevice}
                </label>
                <input id="signin-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className={input} />
              </>
            ) : null}
            {error ? <p className="mt-3 text-[13px] text-[#8d2e13]">{error}</p> : null}
            <button type="submit" disabled={busy || !email.includes("@") || (sent && otp.replace(/\D/g, "").length < 8)} className={button}>
              {busy ? (sent ? copy.signingIn : copy.sending) : sent ? copy.signIn : copy.sendCode}
            </button>
            {sent ? (
              <button type="button" onClick={() => setSent(false)} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.sendNewCode}
              </button>
            ) : null}
            {deviceOffered ? (
              <button type="button" onClick={() => switchMode("device")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.officialSignIn}
              </button>
            ) : null}
            <button type="button" onClick={() => switchMode("code")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
              {copy.haveCode}
            </button>
          </form>
        ) : mode === "register" ? (
          <form onSubmit={submitRegister}>
            <label className={fieldLabel} htmlFor="register-email">
              {copy.email}
            </label>
            <input
              id="register-email"
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(null); }}
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              className={input}
            />
            <label className={fieldLabel} htmlFor="register-code">
              {copy.emailCode}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="register-code"
                value={registerCode}
                onChange={(e) => { setRegisterCode(e.target.value.replace(/\D/g, "").slice(0, 8)); setError(null); }}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="12345678"
                className={input + " flex-1"}
              />
              <button
                type="button"
                onClick={() => void sendRegisterCode()}
                disabled={busy || !email.includes("@")}
                className="shrink-0 rounded-[11px] border border-[#d5cdbb] bg-white px-3 text-[12.5px] font-medium text-[#171b19] disabled:opacity-50"
              >
                {registerSent ? copy.sendNewCode : copy.sendCode}
              </button>
            </div>
            <label className={fieldLabel} htmlFor="register-password">
              {copy.password}
            </label>
            <input
              id="register-password"
              type="password"
              value={registerPassword}
              onChange={(e) => { setRegisterPassword(e.target.value); setError(null); }}
              autoComplete="new-password"
              spellCheck={false}
              className={input}
            />
            {error ? <p className="mt-3 text-[13px] text-[#8d2e13]">{error}</p> : null}
            <button type="submit" disabled={busy || !email.includes("@") || registerCode.replace(/\D/g, "").length < 8 || registerPassword.length < 8} className={button}>
              {busy ? copy.signingIn : copy.registerSubmit}
            </button>
            <button type="button" onClick={() => switchMode("password")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
              {copy.backToSignIn}
            </button>
          </form>
        ) : mode === "reset" ? (
          <form onSubmit={submitReset}>
            <label className={fieldLabel} htmlFor="reset-email">
              {copy.email}
            </label>
            <input
              id="reset-email"
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(null); }}
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              className={input}
            />
            <label className={fieldLabel} htmlFor="reset-code">
              {copy.emailCode}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="reset-code"
                value={resetCode}
                onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, "").slice(0, 8)); setError(null); }}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="12345678"
                className={input + " flex-1"}
              />
              <button
                type="button"
                onClick={() => void sendResetCode()}
                disabled={busy || !email.includes("@")}
                className="shrink-0 rounded-[11px] border border-[#d5cdbb] bg-white px-3 text-[12.5px] font-medium text-[#171b19] disabled:opacity-50"
              >
                {resetSent ? copy.sendNewCode : copy.sendCode}
              </button>
            </div>
            <label className={fieldLabel} htmlFor="reset-password">
              {copy.newPassword}
            </label>
            <input
              id="reset-password"
              type="password"
              value={resetPassword}
              onChange={(e) => { setResetPassword(e.target.value); setError(null); }}
              autoComplete="new-password"
              spellCheck={false}
              className={input}
            />
            {error ? <p className="mt-3 text-[13px] text-[#8d2e13]">{error}</p> : null}
            <button type="submit" disabled={busy || !email.includes("@") || resetCode.replace(/\D/g, "").length < 8 || resetPassword.length < 8} className={button}>
              {busy ? copy.signingIn : copy.resetSubmit}
            </button>
            <button type="button" onClick={() => switchMode("password")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
              {copy.backToSignIn}
            </button>
          </form>
        ) : (
          <form onSubmit={submitCode}>
            <label className={fieldLabel} htmlFor="pair-code">
              {copy.pairingCode}
            </label>
            <input
              id="pair-code"
              value={code}
              onChange={(e) => {
                // 手机上多半是粘贴来的，带空格、小写或分隔符；统一成大写 12 位，退格不受影响。
                setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 12));
                const next = newAttemptId();
                setAttemptId(next);
                try { sessionStorage.setItem("mengbot-pair-attempt", next); } catch { /* private mode */ }
              }}
              placeholder="XXXX-XXXX-XXXX"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              enterKeyHint="go"
              spellCheck={false}
              className={`${input} font-mono text-[15px] tracking-[0.12em]`}
            />
            <label className={fieldLabel} htmlFor="pair-label">
              {copy.thisDevice}
            </label>
            <input id="pair-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} className={input} />
            {error ? <p className="mt-3 text-[13px] text-[#8d2e13]">{error}</p> : null}
            <button type="submit" disabled={busy || code.replace(/[^a-z0-9]/gi, "").length < 6} className={button}>
              {busy ? copy.connecting : copy.connect}
            </button>
            {deviceOffered ? (
              <button type="button" onClick={() => switchMode("device")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.officialSignIn}
              </button>
            ) : null}
            {emailOffered ? (
              <button type="button" onClick={() => switchMode("email")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.signInWithEmail}
              </button>
            ) : null}
            {passwordOffered ? (
              <button type="button" onClick={() => switchMode("password")} className="mt-3 w-full text-[13px] text-[#5d655f] underline">
                {copy.usePassword}
              </button>
            ) : null}
          </form>
        )}
        {accountMode ? (
          <p className="mt-6 text-center text-[13px] text-[#5d655f]">
            {copy.registerPrompt}{" "}
            {passwordOffered ? (
              <button type="button" onClick={() => switchMode("register")} className="font-semibold text-[#176b52] underline">
                {copy.register}
              </button>
            ) : (
              <a href={accountCenterUrl()} target="_blank" rel="noreferrer" className="font-semibold text-[#176b52] underline">
                {copy.register}
              </a>
            )}
          </p>
        ) : null}
      </div>
    </main>
  );
}
