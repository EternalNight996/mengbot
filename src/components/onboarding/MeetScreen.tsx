import { useEffect, useMemo, useState } from "react";
import { ArrowUp, Check, Plus } from "lucide-react";
import { engineReady } from "@/components/EngineLibrary";
import { usePrefersReducedMotion } from "@/components/mascot-clock";
import { MengBotMascotFigure } from "@/components/MengBotMascot";
import { brand, productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { engineErrorText } from "@/lib/engine-error-text";
import { activeLocale, t } from "@/lib/i18n";
import { aiWorks, welcomeAiChoices } from "@/lib/onboarding";
import { useStore } from "@/state/store";
import { ConnectAiDialog } from "./ConnectAi";
import { MeetAggregate } from "./MeetAggregate";
import { PILL, SignInPill, useSignInPill } from "./SignInPill";
import { useWelcomeAi } from "./welcome-ai";

const LOGO_SIZE = 72;
/** The first screen's own mark when no white-label logo takes its place: the mascot's full figure, a size up from the
 *  icon it replaced so its feet, wings and chest token still read. */
const FIGURE_SIZE = 96;
const PLACEHOLDER_MS = 700;
const GRAPHEME_MS = 35;

function graphemes(text: string): string[] {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  return Segmenter ? Array.from(new Segmenter(activeLocale(), { granularity: "grapheme" }).segment(text), (part) => part.segment) : Array.from(text);
}

/** The demo's one sentence, typed once after the placeholder has been read; reduced motion shows it whole. */
function useDemoSentence(reduced: boolean): { text: string; typing: boolean; waiting: boolean } {
  const parts = useMemo(() => graphemes(t("onboarding.meet.demo")), []);
  const [typed, setTyped] = useState(reduced ? parts.length : -1);
  useEffect(() => {
    if (reduced || typed >= parts.length) return;
    const timer = setTimeout(() => setTyped((now) => now + 1), typed < 0 ? PLACEHOLDER_MS : GRAPHEME_MS);
    return () => clearTimeout(timer);
  }, [reduced, typed, parts.length]);
  const shown = reduced ? parts.length : typed;
  return { text: parts.slice(0, Math.max(0, shown)).join(""), typing: shown >= 0 && shown < parts.length, waiting: shown < 0 };
}

function DemoComposer({ reduced }: { reduced: boolean }) {
  const { text, typing, waiting } = useDemoSentence(reduced);
  return (
    <div aria-hidden="true" data-demo-composer=""
      className="absolute left-1/2 top-[calc(50%-14px)] flex min-h-[76px] w-[348px] max-w-[calc(100%-32px)] -translate-x-1/2 select-none flex-col gap-2.5 rounded-[22px] border-[0.5px] border-ink/10 bg-composer px-2 pb-2 pt-3 text-left [:root[data-skin=daylight]_&]:shadow-[0_2px_8px_-1px_rgb(0_0_0/0.05),0_1px_2px_rgb(0_0_0/0.03)]">
      <div className="mx-2 whitespace-nowrap text-[14px] leading-5">
        {waiting ? <span className="text-ink-tertiary">{t("onboarding.meet.placeholder", { app: productName() })}</span> : <span className="text-ink">{text}</span>}
        {!reduced && (waiting || typing) && <span className="animate-meet-caret ml-px inline-block h-[15px] w-[1.5px] translate-y-[2px] bg-ink align-[-2px]" />}
      </div>
      <div className="flex items-center justify-between">
        <span className="flex size-7 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-composer))] text-ink-tertiary"><Plus size={14} /></span>
        <span className="flex size-7 items-center justify-center rounded-full bg-ink text-app"><ArrowUp size={14} strokeWidth={2} /></span>
      </div>
    </div>
  );
}

/** The first run's first screen: the app's name, its product logo and a composer typing one sentence, then one pill. On
 * this computer's own desktop with the account bridge, MengBot aggregate comes first: the person signs in with their
 * MengBot account (or sees it is already connected), and an AI account subscription is the clear second choice under
 * it. Once they pick that choice (or where there is no bridge: a browser, a hosted place, another server) the screen is
 * the AI welcome as before: with no AI working yet the pill is the sign-in, and Next comes once it has answered its
 * test message. */
export function MeetScreen({ hosted, onNext }: { hosted: boolean; onNext: () => void }) {
  const { state } = useStore();
  const reduced = usePrefersReducedMotion();
  // Only this computer's own desktop page gets the account bridge; a browser, a remote page, a hosted place or a
  // remote server's page has none, and keeps the AI-only welcome with no sign-in button that cannot work.
  const bridge = !hosted && window.ogb?.remoteClient?.active !== true ? window.ogb?.mengbotAccount : undefined;
  const [view, setView] = useState<"aggregate" | "ai">(() => bridge ? "aggregate" : "ai");
  const showingAggregate = Boolean(bridge) && view === "aggregate";
  // An AI already passed must not skip the aggregate first step: its test only runs once the AI route is chosen.
  const testingAi = !hosted && !showingAggregate;
  // An AI counts once it answered a test message (or cannot be sent one); OpenCode's free model never does.
  const tested = useWelcomeAi(state.instances, testingAi);
  const ready = aiWorks(tested);
  const known = state.instances.length > 0;
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (testingAi && known && !ready && tested?.state !== "testing") setAsking(true);
  }, [testingAi, known, ready, tested?.state]);
  const { recommended } = welcomeAiChoices(state.instances, engineReady);
  // Installing used to leave the pre-install failure on screen: once the refreshed list is in, test the AI again.
  const recheckInstalled = () => {
    if (tested?.state === "failed") tested.retry();
  };
  const pill = useSignInPill(recommended, recheckInstalled);
  const [dialog, setDialog] = useState(false);

  // A white-label brand file's own logo when one is set; otherwise the mascot itself is the first thing this install
  // shows, greeting the person before the demo composer underneath types its sentence.
  const logo = brand().logo;
  const markSize = logo ? LOGO_SIZE : FIGURE_SIZE;
  // The figure is 96 against the icon's 72: it keeps the icon's bottom edge and grows into the empty space above, so
  // nothing under it — the demo composer, the pill — moves.
  const markTop = 75 + (markSize - LOGO_SIZE) / 2;
  const failure = pill.error
    ? engineErrorText(pill.error, recommended?.displayName)
    : tested?.state === "failed"
      ? tested.error ? engineErrorText(tested.error, tested.instance.displayName) : t("onboarding.engines.noAnswer", { name: tested.instance.displayName })
      : null;
  const signingIn = asking && !ready;
  return (
    <div className="relative h-full min-h-[600px] w-full text-center">
      <h1 id="welcome-title" className="absolute left-1/2 top-[calc(50%-264px)] w-max max-w-[min(560px,calc(100%-32px))] -translate-x-1/2 text-[28px] font-normal leading-[34px] tracking-[-0.02em] text-ink">
        {t("onboarding.meet.title", { app: productName() })}
      </h1>
      <span data-meet-logo="" data-meet-mark={logo ? "logo" : "figure"} className="absolute left-1/2 flex -translate-x-1/2 -translate-y-1/2" style={{ top: `calc(50% - ${markTop}px)`, width: markSize, height: markSize }}>
        {logo
          ? <img src={logo} alt="" width={LOGO_SIZE} height={LOGO_SIZE} className="size-full object-contain" />
          : <MengBotMascotFigure size={FIGURE_SIZE} mood="happy" className="size-full" />}
      </span>
      <DemoComposer reduced={reduced} />
      {hosted && (
        <p className="absolute left-1/2 top-[calc(50%+86px)] w-[420px] max-w-[calc(100%-32px)] -translate-x-1/2 text-[13px] leading-[18px] text-ink-secondary">
          {t("onboarding.hosted.intro")}
        </p>
      )}
      {showingAggregate && bridge ? (
        <MeetAggregate bridge={bridge} configAccount={state.config?.mengbotAccount} onNext={onNext} onChooseAi={() => setView("ai")} />
      ) : (
      <div className="absolute left-1/2 top-[calc(50%+200px)] flex w-[320px] max-w-[calc(100%-32px)] -translate-x-1/2 flex-col items-center">
        {asking && ready && tested && (
          <p role="status" data-ai-connected="" className="absolute -top-8 flex items-center gap-1.5 whitespace-nowrap text-[13px] leading-[18px] text-success">
            <Check size={14} strokeWidth={2.5} aria-hidden="true" />{t("onboarding.meet.connected", { name: tested.instance.displayName })}
          </p>
        )}
        {signingIn ? (
          <SignInPill pill={pill} instance={recommended} waiting={tested?.state === "testing"} onDialog={() => setDialog(true)} />
        ) : (
          <button type="button" data-primary="" onClick={onNext} className={cn(PILL, asking && "animate-fade-in [animation-duration:150ms]")}>
            {t("onboarding.meet.next")}
          </button>
        )}
        {signingIn && (
          <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">
            <button type="button" onClick={() => setDialog(true)} className="rounded transition-colors hover:text-ink">{t("onboarding.meet.otherWays")}</button>
            <span aria-hidden="true"> · </span>
            <button type="button" data-welcome-later="" onClick={onNext} className="rounded transition-colors hover:text-ink">{t("onboarding.meet.setupLater")}</button>
          </p>
        )}
        {signingIn && failure && <p role="alert" className="mt-2 text-[13px] leading-[18px] text-danger">{failure}</p>}
      </div>
      )}
      {!showingAggregate && dialog && <ConnectAiDialog hosted={hosted} tested={tested} onClose={() => setDialog(false)} />}
    </div>
  );
}
