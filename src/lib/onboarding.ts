import { ONBOARDING_CLOUD_HINT, WELCOME_VERSION } from "../../shared/runtime/onboarding-record.mjs";
import { siteUrl } from "./site-domain";
import { freeFallback, rankAis, type AiTestState, type RankableAi } from "../../shared/ai-ranking";

export interface OnboardingStatus {
  completedAt: string;
  version: number;
  reelSeen: boolean;
  hintsSeen: string[];
  firstTurnAt?: string;
}

export { ONBOARDING_CLOUD_HINT, WELCOME_VERSION };

export const EMPTY_ONBOARDING: OnboardingStatus = {
  completedAt: "",
  version: 0,
  reelSeen: false,
  hintsSeen: [],
};

export interface WelcomeViewer {
  hosted: boolean;
  canSave: boolean;
  cloudHome?: boolean;
}

export const LOCAL_VIEWER: WelcomeViewer = { hosted: false, canSave: true };

export function hostedMember(viewer: WelcomeViewer | null): boolean {
  return Boolean(viewer?.hosted && !viewer.canSave);
}

export function spotlightsQuiet(viewer: WelcomeViewer | null): boolean {
  return viewer === null || hostedMember(viewer);
}

export function welcomeViewer(session: unknown): WelcomeViewer {
  const record = session && typeof session === "object" ? (session as { hosted?: unknown; scopes?: unknown; cloudHome?: unknown }) : {};
  return {
    hosted: record.hosted === true,
    canSave: Array.isArray(record.scopes) ? record.scopes.includes("admin") : true,
    ...(record.cloudHome === true ? { cloudHome: true } : {}),
  };
}

export function welcomeDue(
  config: { onboarding?: OnboardingStatus } | null | undefined,
  options: { remoteClient: boolean; legacyDone: boolean; hosted?: boolean; canSave?: boolean; cloudHome?: boolean },
): boolean {
  if (options.remoteClient || options.cloudHome) return false;
  if (options.canSave === false) return false;
  if (options.hosted && options.canSave !== true) return false;
  if (!config) return false;
  const record = config.onboarding ?? EMPTY_ONBOARDING;
  if (record.completedAt && record.version >= WELCOME_VERSION) return false;
  if (!record.completedAt && options.legacyDone) return false;
  return true;
}

export function completionPatch(now: Date = new Date()): { onboarding: { completedAt: string; version: number } } {
  return { onboarding: { completedAt: now.toISOString(), version: WELCOME_VERSION } };
}

/** Kept by an install whose first run ended by meeting its Chief of Staff: its first conversation stays quiet (no
 * corner notices until a reply, no spotlights). */
export const MET_CHIEF_HINT = "met-chief-v1";

/** The first run's record: done, and marked as the one that met the Chief (MET_CHIEF_HINT). */
export function firstRunPatch(
  record: OnboardingStatus | undefined,
  now: Date = new Date(),
): { onboarding: { completedAt: string; version: number; hintsSeen?: string[] } } {
  const have = record?.hintsSeen ?? [];
  return { onboarding: { ...completionPatch(now).onboarding, ...(have.includes(MET_CHIEF_HINT) ? {} : { hintsSeen: [...have, MET_CHIEF_HINT] }) } };
}

export function hintSeen(record: OnboardingStatus | undefined, id: string): boolean {
  return (record?.hintsSeen ?? []).includes(id);
}

export function hintSeenPatch(
  record: OnboardingStatus | undefined,
  id: string,
): { onboarding: { hintsSeen: string[] } } | null {
  if (hintSeen(record, id)) return null;
  return { onboarding: { hintsSeen: [...(record?.hintsSeen ?? []), id] } };
}


export type BeatId = "meet" | "chief";

/** Every screen the first run can show, in the order it shows them. */
export const BEAT_ORDER: readonly BeatId[] = ["meet", "chief"];

/** Two screens, then the chat: meeting the app (and connecting an AI when none works), then the Chief of Staff. A hosted
 * place's admin only meets the app: their team's bots and Chief are already set up. */
export function beatsFor(options: { hosted?: boolean }): BeatId[] {
  return options.hosted ? ["meet"] : ["meet", "chief"];
}

/** Where a reloaded first run opens: the saved screen while it is offered, else the first. */
export function resumeBeat(beats: readonly BeatId[], saved: BeatId | undefined): BeatId {
  return saved && beats.includes(saved) ? saved : beats[0] ?? "meet";
}

export function onboardingCloudOffered(record: OnboardingStatus | undefined): boolean {
  return hintSeen(record, ONBOARDING_CLOUD_HINT);
}

let welcomeShown = 0;
/** The welcome flow is on screen (WelcomeFlow, until it closes): a Cloud sheet over it never switches the window away. */
export function showWelcome(): () => void {
  welcomeShown++;
  let gone = false;
  return () => { if (!gone) { gone = true; welcomeShown--; } };
}
export function welcomeOnScreen(): boolean {
  return welcomeShown > 0;
}

const WELCOME_FINISHED_KEY = "mengbot.onboarding.welcomeFinished";
/** The first-run welcome ended in this app session (never a replay): the full-screen Cloud Pro popup waits for a later
 * launch rather than following it. Kept for the window's session, so a reload counts as the same launch. */
// Where browser storage is blocked, this page's memory stands in for it.
let welcomeFinishedRemembered = false;
export function markWelcomeFinished(): void {
  try {
    sessionStorage.setItem(WELCOME_FINISHED_KEY, "1");
  } catch {
    welcomeFinishedRemembered = true;
  }
}
export function welcomeFinishedThisLaunch(): boolean {
  try {
    return sessionStorage.getItem(WELCOME_FINISHED_KEY) === "1";
  } catch {
    return welcomeFinishedRemembered;
  }
}

export const DEFAULT_ADMIN_ORIGIN = siteUrl("admin");

export function organisationSignIn<Bridge>(
  ogb: { organization?: Bridge; remoteClient?: { active?: boolean } } | undefined,
  options: { hosted: boolean },
): Bridge | undefined {
  if (options.hosted || !ogb || ogb.remoteClient?.active === true) return undefined;
  return ogb.organization;
}

export function companyModelCount(state: { providers?: Array<{ configured: boolean; models: string[] }> } | null): number {
  return (state?.providers ?? []).reduce((total, provider) => total + (provider.configured ? provider.models.length : 0), 0);
}

interface AiChoice {
  driverKind: string;
  access?: string;
  readOnly?: boolean;
  snapshot?: { freeFallback?: boolean };
}

interface OfferableAi extends AiChoice {
  install?: unknown;
}

/** The one way the welcome recommends among `instances`, in the shared ranking's order (shared/ai-ranking.ts: DeepSeek
 * Harness, this build's default vendor, then a Claude account, then a ChatGPT plan…), and every other way. */
export function aiChoices<Instance extends AiChoice>(instances: readonly Instance[]): { recommended?: Instance; others: Instance[] } {
  const plan = (instance: Instance) => !instance.readOnly && instance.access !== "api" && instance.access !== "custom";
  const recommended = rankAis(instances.filter(plan))[0] ?? instances.find((instance) => !instance.readOnly);
  return { recommended, others: instances.filter((instance) => instance !== recommended) };
}

/** What the welcome offers to install or connect, and the one it recommends first. Only AIs this computer can set up
 * itself (`install`) and that are not an organization's read-only model take part. DeepSeek Harness, the build's default
 * vendor, is the recommendation whenever such an instance exists — whether or not it is already installed and signed in,
 * since its test message can fail while the first screen still offers it again. Only with no DeepSeek Harness to offer
 * does the shared ranking pick among the ones not ready yet (a Claude account, then a ChatGPT plan, and so on). */
export function welcomeAiChoices<Instance extends OfferableAi>(
  instances: readonly Instance[],
  ready: (instance: Instance) => boolean,
): { recommended?: Instance; others: Instance[] } {
  const installable = instances.filter((instance) => Boolean(instance.install) && !instance.readOnly);
  const deepseek = installable.find((instance) => instance.driverKind === "deepseekAgent");
  if (deepseek) {
    return { recommended: deepseek, others: installable.filter((instance) => instance !== deepseek && !ready(instance)) };
  }
  return aiChoices(installable.filter((instance) => !ready(instance)));
}

/** The AI the welcome's Connect an AI step stands on: the best ready AI (the same ranking) that isn't OpenCode's free
 * backup, passing over one whose test message got no answer. An AI not tested yet is `testing`; none ready is null. */
export function welcomeAi<Instance extends RankableAi>(
  instances: readonly Instance[],
  ready: (instance: Instance) => boolean,
  test: (instance: Instance) => AiTestState | undefined,
): { instance: Instance; state: AiTestState } | null {
  let silent: Instance | undefined;
  for (const instance of rankAis(instances.filter((candidate) => ready(candidate) && !freeFallback(candidate)))) {
    const state = test(instance) ?? "testing";
    if (state !== "failed") return { instance, state };
    silent ??= instance;
  }
  return silent ? { instance: silent, state: "failed" } : null;
}

/** It answered its test, or has no way to be tested and is trusted as before. */
export function aiWorks(found: { state: AiTestState } | null): boolean {
  return found?.state === "passed" || found?.state === "untestable";
}

interface SignInStep {
  snapshot: { state: string; authenticated?: boolean };
  authentication?: unknown;
  install?: { server?: unknown; managed?: unknown };
}

/** Whether the welcome's plain sign-in line fits this setup: a sign-in on the provider's own website, or a setup the app
 * does by itself before one. A step finished in Terminal keeps the setup's own instructions. */
export function plainSignIn(instance: SignInStep): boolean {
  return instance.snapshot.state === "available" && instance.snapshot.authenticated === false
    ? Boolean(instance.authentication)
    : Boolean(instance.install?.server || instance.install?.managed);
}

export function cloudSignInDue<Instance>(
  viewer: WelcomeViewer | null,
  state: { connected: boolean; instances: readonly Instance[] },
  ready: (instance: Instance) => boolean,
): boolean {
  return Boolean(viewer?.cloudHome && viewer.canSave) && state.connected && state.instances.length > 0 && !state.instances.some(ready);
}


export function reducedMotion(): boolean {
  if (typeof document !== "undefined" && document.documentElement.dataset.reducedMotion === "true") return true;
  return globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}
