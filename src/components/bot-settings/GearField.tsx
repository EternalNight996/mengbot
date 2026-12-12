import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { GEAR_IDS, parseGear, type BotGear, type GearId } from "../../../shared/gear";
import { Select } from "../Select";
import type { BotPatch } from "./useBotSettingsDerived";

/** A label and the one-line reason it is the right gear, per gear. Letters only: the ids themselves are the option values. */
const GEAR_KEYS = {
  redteam: ["botSettings.gear.option.redteam", "botSettings.gear.detail.redteam"],
  recon: ["botSettings.gear.option.recon", "botSettings.gear.detail.recon"],
  lateral: ["botSettings.gear.option.lateral", "botSettings.gear.detail.lateral"],
  radio: ["botSettings.gear.option.radio", "botSettings.gear.detail.radio"],
  re: ["botSettings.gear.option.re", "botSettings.gear.detail.re"],
  custom: ["botSettings.gear.option.custom", "botSettings.gear.detail.custom"],
} as const satisfies Record<GearId, readonly [string, string]>;

/** No gear first: it is what a bot with no gear stored shows, and what an older bots.json reads as. */
const CHOICES: readonly BotGear[] = ["", ...GEAR_IDS];

export function GearField({ bot, patch }: { bot: Bot; patch: (patch: BotPatch) => void }) {
  const fieldId = `gear-${bot.id}`;
  return (
    <div className="rounded-xl bg-card p-4" data-gear-field>
      <label htmlFor={fieldId} className="block text-[15px] font-medium text-ink">{t("botSettings.gear.title")}</label>
      <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botSettings.gear.subtitle")}</div>
      <Select
        id={fieldId}
        className="mt-3 w-full max-w-[280px]"
        value={bot.gear ?? ""}
        onChange={(event) => patch({ gear: parseGear(event.target.value) })}
      >
        {CHOICES.map((gear) => (
          <option
            key={gear || "none"}
            value={gear}
            title={gear ? t(GEAR_KEYS[gear][1]) : t("botSettings.gear.detail.none")}
          >
            {gear ? t(GEAR_KEYS[gear][0]) : t("botSettings.gear.none")}
          </option>
        ))}
      </Select>
      <div className="mt-3 text-[13px] leading-relaxed text-ink-secondary">{t("botSettings.gear.help")}</div>
    </div>
  );
}
