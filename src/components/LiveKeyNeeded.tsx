import { useEffect, useId } from "react";
import { KeyRound, Sparkles } from "lucide-react";

import { CAPABILITY_LABEL_KEY } from "@/lib/ai-capabilities";
import { liveDisclosure } from "@/lib/call-mode";
import { mengbotLiveModel } from "@/lib/live-call-owner";
import { dismissLiveNotice } from "@/lib/live-call-media";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { openKeySettings } from "./keys/key-focus";
import { LiveKeySetup } from "./LiveKeySetup";
import { LiveProviderSettings } from "./LiveProviderSettings";

export function LiveKeyNeeded() {
  const { state, dispatch } = useStore();
  const titleId = useId();
  const live = state.config?.live;
  const azure = live?.provider === "azure";
  // A key is tied to the endpoint it is saved for, so the endpoint comes first.
  const keyForm = azure && Boolean(live?.azureEndpoint) && live?.keySource !== "live";
  // Who really answers: only a call the app would dial may be named. Today MengBot's own realtime relay
  // is not open (see lib/live-call-owner), so takeover tells the truth below and the key panel stays.
  const aggregateModel = mengbotLiveModel({
    takeover: state.config?.ai?.takeover === true,
    live,
    assignedCall: state.config?.ai?.assigned?.call,
  });
  if (aggregateModel) {
    return <section aria-labelledby={titleId} className="flex flex-col gap-2.5 rounded-xl border border-hairline bg-panel p-4 text-left text-[13px]">
      <div className="flex items-start gap-2.5">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-ink-secondary" aria-hidden="true" />
        <h2 id={titleId} className="text-[14px] font-medium leading-[1.4] text-ink">{t("settings.ai.takeover")}</h2>
      </div>
      <p data-live-call-model className="text-[12px] leading-[1.45] text-ink-secondary">
        {t("settings.ai.current", {
          model: aggregateModel,
          source: t("settings.ai.source.mengbot"),
          reason: t("settings.ai.reason.auto.mengbot"),
        })}
      </p>
      <DismissWhenReady ready={live?.configured === true} />
    </section>;
  }
  return <section aria-labelledby={titleId} className="flex flex-col gap-2.5 rounded-xl border border-hairline bg-panel p-4 text-left text-[13px]">
    <div className="flex items-start gap-2.5">
      <KeyRound size={16} className="mt-0.5 shrink-0 text-ink-secondary" aria-hidden="true" />
      <h2 id={titleId} className="text-[14px] font-medium leading-[1.4] text-ink">{t(azure ? "call.live.needsAzure" : "call.live.needsKey")}</h2>
    </div>
    {state.config?.ai?.takeover === true && (
      <p data-live-no-aggregate className="text-[12px] leading-[1.45] text-ink-tertiary">
        {t(CAPABILITY_LABEL_KEY.call)} · {t("settings.ai.noAggregate")}
      </p>
    )}
    <LiveProviderSettings />
    {azure && <DismissWhenReady ready={live?.configured === true} />}
    {keyForm && <LiveKeySetup compact onSaved={() => {}} />}
    {!azure && <button type="button" className="ui-button ui-button-primary self-start" onClick={() => { dismissLiveNotice(); dispatch(openKeySettings("openai", "liveCalls")); }}>{t("call.live.openApiKeys")}</button>}
    <p className="text-[12px] leading-[1.45] text-ink-tertiary">{!keyForm && `${liveDisclosure({ cloudHome: state.config?.cloudHome === true, azure })} `}{t(azure ? "call.live.azureCost" : "call.live.cost")}</p>
  </section>;
}

function DismissWhenReady({ ready }: { ready: boolean }) {
  useEffect(() => {
    if (ready) dismissLiveNotice();
  }, [ready]);
  return null;
}
