// Works because styles.css keys skins on [data-skin], not :root[data-skin], so any element opens a skin context for its
// subtree.
import { Check } from "lucide-react";
import { PICKER_SKINS, applySkin, resolveSkin, type SkinId } from "@/lib/skins";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setDressUp, useDressUp } from "@/lib/halloween-dress";
import { setDreamyDressUp, useDreamyDressUp } from "@/lib/dreamy-dress";
import type { BotBodyId } from "../../shared/bot-body";
import type { MengColor } from "@/lib/mascot";
import { MengAvatar } from "./Avatar";
import { Switch } from "./SettingsPrimitives";
import { useSkinChoice } from "./ThemeRow";

const SKIN_COPY: Record<SkinId, { name: LocaleKey; tagline: LocaleKey }> = {
  midnight: { name: "settings.skin.midnight.name", tagline: "settings.skin.midnight.tagline" },
  atelier: { name: "settings.skin.atelier.name", tagline: "settings.skin.atelier.tagline" },
  foundry: { name: "settings.skin.foundry.name", tagline: "settings.skin.foundry.tagline" },
  lagoon: { name: "settings.skin.lagoon.name", tagline: "settings.skin.lagoon.tagline" },
  graphite: { name: "settings.skin.graphite.name", tagline: "settings.skin.graphite.tagline" },
  linen: { name: "settings.skin.linen.name", tagline: "settings.skin.linen.tagline" },
  dusk: { name: "settings.skin.dusk.name", tagline: "settings.skin.dusk.tagline" },
  daylight: { name: "settings.skin.daylight.name", tagline: "settings.skin.daylight.tagline" },
  meadow: { name: "settings.skin.meadow.name", tagline: "settings.skin.meadow.tagline" },
  pop: { name: "settings.skin.pop.name", tagline: "settings.skin.pop.tagline" },
  halloween: { name: "settings.skin.halloween.name", tagline: "settings.skin.halloween.tagline" },
  dreamy: { name: "settings.skin.dreamy.name", tagline: "settings.skin.dreamy.tagline" },
  bio: { name: "settings.skin.bio.name", tagline: "settings.skin.bio.tagline" },
  ukiyoe: { name: "settings.skin.ukiyoe.name", tagline: "settings.skin.ukiyoe.tagline" },
  stag: { name: "settings.skin.stag.name", tagline: "settings.skin.stag.tagline" },
  owl: { name: "settings.skin.owl.name", tagline: "settings.skin.owl.tagline" },
  hummingbird: { name: "settings.skin.hummingbird.name", tagline: "settings.skin.hummingbird.tagline" },
  otter: { name: "settings.skin.otter.name", tagline: "settings.skin.otter.tagline" },
  fox: { name: "settings.skin.fox.name", tagline: "settings.skin.fox.tagline" },
  rabbit: { name: "settings.skin.rabbit.name", tagline: "settings.skin.rabbit.tagline" },
};

function Miniature({ skin }: { skin: SkinId }) {
  return (
    <div
      data-skin={skin}
      data-skin-preview=""
      aria-hidden="true"
      className="flex h-[78px] w-full overflow-hidden rounded-lg bg-app ring-1 ring-hairline/60"
    >
      <div className="flex w-[11px] shrink-0 flex-col items-center gap-[3px] bg-panel pt-[5px]">
        <span className="size-[5px] rounded-full bg-accent" />
        <span className="size-[5px] rounded-full bg-ink-secondary/40" />
        <span className="size-[5px] rounded-full bg-ink-secondary/40" />
      </div>
      <div className="flex w-[30px] shrink-0 flex-col gap-[3px] border-r border-hairline bg-panel p-[4px]">
        <span className="flex h-[9px] w-full items-center gap-[2px] rounded-sm bg-raised px-[2px]">
          <span className="size-[4px] shrink-0 rounded-full bg-accent" />
          <span className="h-[2px] flex-1 rounded-full bg-ink/50" />
        </span>
        <span className="h-[3px] w-[80%] rounded-full bg-ink-secondary/30" />
        <span className="h-[3px] w-[62%] rounded-full bg-ink-secondary/30" />
        <span className="h-[3px] w-[74%] rounded-full bg-ink-secondary/30" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-[4px] p-[6px]">
        <span className="h-[13px] w-[62%] self-end rounded-md bg-bubble-user" />
        <div className="flex w-[88%] flex-col gap-[3px] rounded-md bg-card p-[4px]">
          <span className="h-[2px] w-full rounded-full bg-ink/45" />
          <span className="h-[2px] w-[85%] rounded-full bg-ink/45" />
          <span className="h-[2px] w-[60%] rounded-full bg-ink-secondary/40" />
        </div>
        <div className="mt-auto flex items-center gap-[4px]">
          <span className="h-[11px] flex-1 rounded-full bg-inset ring-1 ring-hairline" />
          <span className="flex size-[11px] items-center justify-center rounded-full bg-accent">
            <span
              className="h-[1.5px] w-[5px] rounded-full"
              style={{ background: "var(--color-accent-ink)" }}
            />
          </span>
        </div>
      </div>
    </div>
  );
}

const HALLOWEEN_PREVIEW: ReadonlyArray<[BotBodyId, MengColor]> = [
  ["pumpkin", "orange"],
  ["ghost", "purple"],
  ["witch", "teal"],
  ["bat", "red"],
];

const DREAMY_PREVIEW: ReadonlyArray<[BotBodyId, MengColor]> = [
  ["cloud", "purple"],
  ["star", "yellow"],
  ["blossom", "green"],
  ["blackhole", "purple"],
];

function DressUpRow({ attr, subtitle, preview, dressed, onChange }: {
  attr: string;
  subtitle: LocaleKey;
  preview: ReadonlyArray<[BotBodyId, MengColor]>;
  dressed: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const title = t("settings.skin.dressUp.title");
  return (
    <div data-dress-up={attr} className="mt-4 flex items-center gap-4 rounded-xl border border-accent-border/40 bg-accent/[0.06] p-3">
      <div className="flex shrink-0 -space-x-1.5" aria-hidden="true">
        {preview.map(([body, color]) => (
          <MengAvatar key={body} color={color} bodyId={body} size={30} animated={false} trackPointer={false} />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-ink">{title}</div>
        <div className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t(subtitle)}</div>
      </div>
      <Switch checked={dressed} aria-label={title} onClick={() => onChange(!dressed)} />
    </div>
  );
}

export function HalloweenDressUpRow() {
  const dressed = useDressUp();
  return (
    <DressUpRow
      attr="halloween"
      subtitle="settings.skin.dressUp.subtitle"
      preview={HALLOWEEN_PREVIEW}
      dressed={dressed}
      onChange={setDressUp}
    />
  );
}

export function DreamyDressUpRow() {
  const dressed = useDreamyDressUp();
  return (
    <DressUpRow
      attr="dreamy"
      subtitle="settings.skin.dreamyDressUp.subtitle"
      preview={DREAMY_PREVIEW}
      dressed={dressed}
      onChange={setDreamyDressUp}
    />
  );
}

export function SkinPicker() {
  const active = resolveSkin(useSkinChoice());

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PICKER_SKINS.map((skin) => {
          const selected = skin.id === active;
          return (
            <button
              key={skin.id}
              type="button"
              onClick={() => {
                applySkin(skin.id);
              }}
              aria-pressed={selected}
              className={cn(
                "cursor-pointer flex flex-col gap-2 rounded-xl border p-2 text-left transition-colors",
                selected
                  ? "border-accent-border bg-control"
                  : "border-hairline/60 hover:border-hairline hover:bg-control/50",
              )}
            >
              <Miniature skin={skin.id} />
              <div className="flex items-start gap-1.5 px-0.5 pb-0.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-ink">{t(SKIN_COPY[skin.id].name)}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-ink-secondary">
                    {t(SKIN_COPY[skin.id].tagline)}
                  </div>
                </div>
                {selected && <Check size={13} className="mt-0.5 shrink-0 text-accent-text" />}
              </div>
            </button>
          );
        })}
      </div>
      {active === "halloween" && <HalloweenDressUpRow />}
      {active === "dreamy" && <DreamyDressUpRow />}
    </>
  );
}
