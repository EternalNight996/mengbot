import { useEffect, useId } from "react";
import { dismissLiveNotice } from "@/lib/live-call-media";
import { Sparkles } from "lucide-react";

import { CAPABILITY_LABEL_KEY } from "@/lib/ai-capabilities";
import { mengbotLiveModel, OWN_CALL_MODELS_SUPPORTED } from "@/lib/live-call-owner";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";

/** Which model answers a Live call. The old "add your own OpenAI key here" panel is gone: a call runs on
 * whatever MengBot takeover or a pinned self-configured model provides, the same way every other capability
 * does. Until either exists the card says so instead of asking for a key. */
export function LiveKeyNeeded() {
  const { state } = useStore();
  const titleId = useId();
  const live = state.config?.live;
  const aggregateModel = mengbotLiveModel({
    takeover: state.config?.ai?.takeover === true,
    live,
    assignedCall: state.config?.ai?.assigned?.call,
  });
  // A pin only counts when this build could actually dial it; until then it is not a promise we can keep.
  const pinned = OWN_CALL_MODELS_SUPPORTED && state.config?.ai?.caps?.call?.mode === "fixed"
    ? state.config.ai.caps.call.modelId
    : undefined;
  return <section aria-labelledby={titleId} className="flex flex-col gap-2.5 rounded-xl border border-hairline bg-panel p-4 text-left text-[13px]">
    <div className="flex items-start gap-2.5">
      <Sparkles size={16} className="mt-0.5 shrink-0 text-ink-secondary" aria-hidden="true" />
      <h2 id={titleId} className="text-[14px] font-medium leading-[1.4] text-ink">{t(CAPABILITY_LABEL_KEY.call)}</h2>
    </div>
    <p data-live-call-model className="text-[12px] leading-[1.45] text-ink-secondary">
      {aggregateModel
        ? t("settings.ai.current", {
          model: aggregateModel,
          source: t("settings.ai.source.mengbot"),
          reason: t("settings.ai.reason.auto.mengbot"),
        })
        : pinned
          // A pinned MengBot catalogue model (mb:) is still an aggregate model, even though the person fixed it
          // instead of letting takeover choose. Only own: pins come from the self-configured instances.
          ? t("settings.ai.current", {
            model: pinned.replace(/^(mb|own):/, ""),
            source: t(pinned.startsWith("mb:") ? "settings.ai.source.mengbot" : "settings.ai.own"),
            reason: t("settings.ai.fixed"),
          })
          : `${t(CAPABILITY_LABEL_KEY.call)} · ${t("settings.ai.noAggregate")}`}
    </p>
    <DismissWhenReady ready={live?.configured === true} />
  </section>;
}

function DismissWhenReady({ ready }: { ready: boolean }) {
  useEffect(() => {
    if (ready) dismissLiveNotice();
  }, [ready]);
  return null;
}
