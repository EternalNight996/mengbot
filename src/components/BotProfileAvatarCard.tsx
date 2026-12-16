import { ImagePlus, Loader2, Trash2 } from "lucide-react";

import type { Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import {
  PICKABLE_STATES,
  MENG_COLOR_LABEL,
  colorSwatch,
  MENG_COLOR_NAMES,
  type MengMotion,
  type MengState,
} from "@/lib/mascot";
import { BOT_AVATAR_CROPS } from "../../shared/bot-avatar";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import { effectiveBotBody, effectiveBotColor, isOfficialDefaultBotLook, isOfficialDefaultBotPlate } from "../../shared/default-bot";
import { HALLOWEEN_BODIES, HALLOWEEN_BODY_IDS } from "../../shared/halloween-bodies";
import { DREAMY_BODIES, DREAMY_BODY_IDS } from "../../shared/dreamy-bodies";
import type { BotBodyId } from "../../shared/bot-body";
import type { MengColor } from "../../shared/wire";
import { BotAvatar, MengAvatar } from "./Avatar";
import { AvatarImageGenerator } from "./AvatarImageGenerator";
import { AvatarFraming, OrganizationAvatarIcons, mascotBodyPatch, mascotColorPatch, resetMascotPatch, useAvatarImage, type AvatarPatch } from "./avatar-editing";
import { t } from "@/lib/i18n";
import { MascotFaceColorPicker } from "./MascotFaceColorPicker";

export function BotProfileAvatarCard({
  bot,
  activeState,
  mascotMotion,
  onPatch,
}: {
  bot: Bot;
  activeState: MengState;
  mascotMotion: { kind: Exclude<MengMotion, "none">; nonce: number } | null;
  onPatch: (patch: AvatarPatch) => void;
}) {
  const { fileRef, crop, uploading, generating, setSavingConnection, busy, error, upload, removeImage, generate } = useAvatarImage(bot, onPatch);
  // The preview, every expression tile, the pressed colour and the pressed body tile all agree on the look actually
  // drawn: the helper's official look (no body recorded, or the deer earlier releases shipped) is the 守夜 owl; an old
  // chrome record reads orange.
  const shownColor = effectiveBotColor(bot);
  const shownBody: BotBodyId = effectiveBotBody(bot);
  // While the helper still wears its own look, the colour drawn is the design's 盘紫 plate and no palette colour has been
  // chosen — so no colour chip is pressed. A chosen colour is the person's own and presses as usual.
  const officialLook = isOfficialDefaultBotLook({ defaultBot: bot.defaultBot, mascotBody: bot.mascotBody });
  const chosenColor = isOfficialDefaultBotPlate(bot) ? null : shownColor;

  return (
    <div className="overflow-hidden rounded-xl border border-hairline/40 bg-card">
      <div className="flex items-center justify-between border-b border-hairline/40 px-3 py-2.5">
        <span className="rounded-lg bg-control px-3 py-1.5 text-[14px] font-medium text-ink">{t("botIdentity.avatar")}</span>
        <button
          disabled={busy}
          onClick={() => onPatch(resetMascotPatch(bot))}
          className="rounded-md px-2 py-1.5 text-[13px] text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50"
        >
          {t("botIdentity.resetMascot")}
        </button>
      </div>

      <div className="p-3">
        <OrganizationAvatarIcons busy={busy} onUpload={(file) => void upload(file)} />
        {crop !== "mascot" && bot.avatarUrl ? (
          <AvatarFraming bot={bot} disabled={busy} onPatch={onPatch} />
        ) : (
          <div className="flex justify-center py-3">
            <BotAvatar
              bot={bot}
              state={activeState}
              size={112}
              motion={mascotMotion?.kind ?? "none"}
              motionKey={mascotMotion?.nonce ?? 0}
            />
          </div>
        )}

        <div className="mt-2 flex gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
            {t("botIdentity.uploadImage")}
          </button>
          {bot.avatarUrl && (
            <button
              type="button"
              onClick={removeImage}
              disabled={busy}
              aria-label={t("botIdentity.removeAvatar")}
              title={t("botIdentity.removeImage")}
              className="flex size-10 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-danger disabled:opacity-50"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
        <div className="mt-1.5 text-[12px] text-ink-secondary">{t("botIdentity.imageTypes")}</div>

        <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
          {t("botIdentity.shape")}
        </div>
        <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-hairline/40">
          {BOT_AVATAR_CROPS.map((candidate, index) => (
            <button
              key={candidate}
              type="button"
              disabled={busy}
              aria-pressed={crop === candidate}
              onClick={() => onPatch({ avatarCrop: candidate })}
              className={cn(
                "py-1.5 text-[13px] disabled:opacity-50",
                index > 0 && "border-l border-hairline/40",
                crop === candidate ? "bg-control text-ink" : "text-ink-secondary hover:bg-control/60 hover:text-ink",
              )}
            >
              {t(`botIdentity.crop.${candidate}` as never)}
            </button>
          ))}
        </div>

        {crop === "mascot" && (
          <>
            <MascotFaceColorPicker bot={bot} disabled={busy} onPatch={onPatch} />
            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botIdentity.expression")}
            </div>
            <div className="grid grid-cols-5 gap-2">
              {PICKABLE_STATES.map((expression) => (
                <button
                  key={expression}
                  type="button"
                  disabled={busy}
                  aria-pressed={activeState === expression}
                  onClick={() => onPatch({ mascotExpression: expression })}
                  className={cn(
                    "flex h-[58px] items-center justify-center rounded-xl bg-inset transition-colors hover:bg-control disabled:opacity-50",
                    activeState === expression && "ring-2 ring-accent-border",
                  )}
                  title={expression}
                  aria-label={`Use ${expression} expression`}
                >
                  <MengAvatar
                    color={shownColor}
                    faceColor={bot.mascotFaceColor}
                    bodyId={shownBody}
                    defaultMascot={officialLook}
                    state={expression}
                    size={42}
                    animated={false}
                  />
                </button>
              ))}
            </div>

            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botIdentity.color")}
            </div>
            <div className="flex flex-wrap gap-2.5">
              {MENG_COLOR_NAMES.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  disabled={busy}
                  aria-pressed={chosenColor === candidate}
                  data-mascot-color={candidate}
                  onClick={() => onPatch(mascotColorPatch(bot, candidate))}
                  className={cn(
                    "size-10 rounded-full border-2 border-transparent transition-transform hover:scale-110 disabled:opacity-50",
                    chosenColor === candidate && "ring-2 ring-accent-border ring-offset-2 ring-offset-card",
                  )}
                  style={{ background: colorSwatch(candidate) }}
                  title={t(MENG_COLOR_LABEL[candidate])}
                  aria-label={`Use ${candidate} mascot color`}
                />
              ))}
            </div>

            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botIdentity.body")}
            </div>
            {/* Twelve bodies: six columns read as two even rows of six. */}
            <div className="grid grid-cols-6 gap-1.5">
              {MASCOT_BODY_IDS.map((id) => (
                <BodyButton key={id} id={id} name={MASCOT_BODIES[id].name} bot={bot} color={shownColor} active={shownBody === id} busy={busy} onPatch={onPatch} />
              ))}
            </div>
            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botPanel.avatar.halloween")}
            </div>
            <div className="grid grid-cols-5 gap-1.5" data-halloween-bodies>
              {HALLOWEEN_BODY_IDS.map((id) => (
                <BodyButton key={id} id={id} name={HALLOWEEN_BODIES[id].name} bot={bot} color={shownColor} active={shownBody === id} busy={busy} onPatch={onPatch} />
              ))}
            </div>
            <div className="mb-2 mt-4 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
              {t("botPanel.avatar.dreamy")}
            </div>
            <div className="grid grid-cols-5 gap-1.5" data-dreamy-bodies>
              {DREAMY_BODY_IDS.map((id) => (
                <BodyButton key={id} id={id} name={DREAMY_BODIES[id].name} bot={bot} color={shownColor} active={shownBody === id} busy={busy} onPatch={onPatch} />
              ))}
            </div>
          </>
        )}

        <AvatarImageGenerator
          botLabel={bot.title || bot.name}
          disabled={uploading}
          generating={generating}
          onGenerate={generate}
          onSavingChange={setSavingConnection}
        />

        {error && <div role="alert" className="mt-3 text-[12px] text-danger">{error}</div>}
      </div>
    </div>
  );
}

function BodyButton({ id, name, bot, color, active, busy, onPatch }: {
  id: BotBodyId;
  name: string;
  bot: Bot;
  color: MengColor;
  active: boolean;
  busy: boolean;
  onPatch: (patch: AvatarPatch) => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={active}
      aria-label={`Use the ${name} body`}
      onClick={() => onPatch(mascotBodyPatch(bot, id))}
      className={cn(
        "flex items-center justify-center rounded-lg py-1.5 disabled:opacity-50",
        active ? "bg-control text-ink" : "text-ink-secondary hover:bg-control/60",
      )}
    >
      <MengAvatar color={color} faceColor={bot.mascotFaceColor} bodyId={id} size={34} animated={false} trackPointer={false} />
    </button>
  );
}