import { capabilitiesAcceptImages, capabilitiesNeedImageOcr } from "@/lib/composer-image-capabilities";
import { openExternalLink } from "@/lib/app-links";
import { directMessageSent, roomMessageSent } from "@/lib/product-events";
import { useComposerDictation } from "@/lib/use-composer-dictation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from "react";
import { Camera, Check, LoaderCircle, Mic, Paperclip, Square, Volume2, VolumeX, X } from "lucide-react";
import { quickShotBlobFromDataUrl } from "@/lib/quick-shot";
import { useStore, visibleMessages, currentTaskBot, type Bot, type Group, type InstanceInfo, type Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useMenuMotion } from "./MenuMotion";
import { ELEVATED_CARD, ELEVATED_FLOAT } from "./elevated";
import { activeLocale, t } from "@/lib/i18n";
import { speechRouteText, useSpeechRouting } from "@/lib/speech-routing";
import { useAdvancedMode } from "@/lib/interface-mode";
import { imeComposing, sendKeyLabel, sendsMessage, useSendKey } from "@/lib/send-key";
import { alternateSend, alternateSendLabel, useFollowUpDefault } from "@/lib/follow-up"; import { followUpChoices, resolveFollowUp, type FollowUp } from "../../shared/follow-up";
import {
  clearComposerDraft,
  DRAFT_MAX_CHARS,
  downloadDraftText,
  draftRevision,
  appendDraftAttachments,
  changeDraftAttachmentPending,
  forgetFailedComposerSend,
  markDraftEdited,
  prependComposerDraft,
  recoverFailedComposerSend,
  rememberFailedComposerSend,
  replaceDraftAttachment,
  restoredSendId,
  restoredRequestText,
  useComposerDraft,
  useComposerChannelMode,
  useDraftAttachmentPending,
  useDraftOversize,
  useFailedComposerSends,
  type ComposerSendSnapshot,
  type FailedComposerSend,
} from "@/lib/drafts";
import { DEVS_CHOICE, MentionMenu, teammateChoices, type MentionChoice } from "./MentionMenu"; import { useTeammates } from "@/state/team-people"; import { hiddenFromSidebar, useViewerEmail } from "@/lib/default-bot";
import { SlashCommandMenu } from "./SlashCommandMenu";
import { MentionTextarea } from "./MentionTextarea";
import { ComposerAttachments, pathForFile } from "./ComposerAttachments";
import { PointedChips } from "./app/PointedChips"; import { SetupRequestChip, setupRequestPlaceholder } from "./SetupOffer";
import { takePointedChips } from "@/lib/pointed-chips";
import { splitTranscriptCitations, type CitationAttachment } from "@/lib/citations";
import { PlaceChip } from "./PlaceChip";
import { ApprovalModeSelector } from "./ApprovalModeSelector";
import { approvalModeFor } from "../../shared/approval-mode";
import { useOnCall } from "@/lib/call";
import { isLiveCallRunning, useLiveMedia } from "@/lib/live-call-media";
import {
  appendPastedText,
  fileAttachment,
  handoffAttachmentImagePreview,
  clipboardHasImages,
  clipboardImageFiles,
  composeMessage,
  dataContextFor,
  discardUnsentUpload,
  composerShouldRefocus,
  composerTakesFocusOnOpen,
  imageAttachmentFromFile, imageBytesLeft, imageSlotsLeft, imagesThatFit,
  replyTargetTakesFocus,
  intakeFiles,
  isLongPaste,
  optimisticImageAttachment,
  pasteAttachment,
  RECORDING_ATTACHMENT_MAX_BYTES,
  releaseAttachmentImagePreview,
  type Attachment,
  type PasteAttachment,
} from "@/lib/composer-attachments";
import { decisionModelName } from "@/lib/decider-model";
import { goalCoordinatorForComposer, jevRoomRoutingOn, openTaskWorking, roomRouteForComposer } from "@/lib/group-routing";
import { composerPlaceholder, sendLabels, SIMPLE_COMPOSER, SIMPLE_CONTROL, slotColors } from "./composer-simple"; import { ComposerSendButton } from "./ComposerSendButton";
import { PendingApprovalActions, PendingApprovalPanel, pendingApprovals } from "./PendingApproval";
import { CallButton } from "./CallView";
import { GroupCallButton } from "./GroupCallView";
import { ApprovalChip, ComposerPlusMenu, GoalToggle, TeachTaskButton } from "./ComposerPlusMenu";
import { PhonePlus } from "./PhonePlus";
import { useThreadApproval } from "./thread-approval";
import { useStackedField, useTallPill } from "./composer-wrap";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { ComposerReplyStrip } from "./ReplyQuote";
import { escapeCancelsReply } from "@/lib/replies";
import { useThreadRefs } from "./ThreadRefs";
import {
  QueuedComposerMessages,
  composerCanSteerQueuedMessages,
  doubleEnterSteerWindowExpiresAt,
  doubleEnterSteersQueue,
} from "./ComposerQueuedMessages";
import { skillAuthoringEnabled } from "@/lib/feature-flags";
import { mentionChoicesForQuery, mentionQueryAt } from "@/lib/mentions"; import { mentionPicksFor, restoreMentionPicks } from "@/lib/mention-picks";
import { serializeThreadRefs, threadTokenFromPaste, threadTokenSpacing } from "@/lib/thread-refs";
import {
  composerHashTrigger,
  composerSlashTrigger,
  goalTextFromComposer,
  pluginSlashCommands,
  replaceComposerTrigger,
  skillSlashCommands,
  slashCommandMatches,
  withReferenceTokens,
  type ComposerSlashCommand,
} from "@/lib/composer-commands";
import { useSlashPlugins } from "@/lib/use-slash-plugins";
import { useSlashSkills } from "@/lib/use-slash-skills";
import { randomUuid } from "@/lib/random-uuid";

const supportsAgents = (instances: InstanceInfo[], candidate?: Bot) =>
  Boolean(candidate && instances.find((instance) => instance.instanceId === candidate.modelSelection.instanceId)?.capabilities?.agentsMcp);

interface ComposerDraftSnapshot extends ComposerSendSnapshot {
  reply: Message | null;
}

export function Composer({
  bot: profile,
  group,
  members,
  onEditLast,
  replyTo,
  onClearReply,
  onConsumeReply,
  onRestoreReply,
  locked: setupLocked = false,
  topSlot,
  referenceChips,
  referenceTokens,
  onSent,
}: {
  bot?: Bot;
  group?: Group;
  members?: Bot[];
  onEditLast?: () => void;
  replyTo?: Message | null;
  onClearReply?: () => void;
  onConsumeReply?: () => void;
  onRestoreReply?: (message: Message, threadId: string) => void;
  locked?: boolean;
  /** The chat's live-call header, attached above the composer shell in the same column (below attachments). */
  topSlot?: ReactNode;
  /** Optional coloured reference chips (e.g. the video workbench's app/skill references) shown at the start of the input row. */
  referenceChips?: ReactNode;
  /** Keyword tokens that carry the attached reference chips into the sent text (for example `#jianying`); cleared with the chips. */
  referenceTokens?: readonly string[];
  /** Called after a message was dispatched, so a host page can bring the conversation on screen. */
  onSent?: () => void;
}) {
  const bot = profile ? currentTaskBot(profile) : undefined;
  const locked = setupLocked || Boolean(bot?.awaitingThreadSnapshot);
  const { state, dispatch } = useStore();
  const { threads, currentBotId } = useThreadRefs();
  const { capabilities } = useDesktopCapabilities();
  const advanced = useAdvancedMode();
  // On a phone the composer is a dock: a round + (attach and every other tool), then one pill with the field, the mic and the voice button.
  const singleRow = useMediaQuery(PHONE_LAYOUT);
  // Simple mode on a wider screen: one pill holding a round +, the field, the mic and one round button in the bot's colour.
  const simpleDock = !advanced && !singleRow;
  const speechRouting = useSpeechRouting(state.config);
  const sendKey = useSendKey(); const followUpDefault = useFollowUpDefault();
  const sendLabel = sendKeyLabel(sendKey);
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const threadId = group?.threadId ?? bot?.threadId ?? "";
  const currentGroupTask = group?.tasks?.find((task) => task.threadId === threadId);
  const groupBusyBotId = currentGroupTask?.busyBotId ?? (currentGroupTask?.working ? group?.busyBotId : (group?.threadId === threadId ? group?.busyBotId : null));
  const groupWorking = group ? openTaskWorking(group) : false;
  const busy = group ? Boolean(groupWorking || groupBusyBotId) : Boolean(bot?.busy);
  const steerInstanceId = group
    ? members?.find((member) => member.id === groupBusyBotId)?.modelSelection.instanceId
    : bot?.modelSelection.instanceId;
  const canSteer =
    state.instances.find((i) => i.instanceId === steerInstanceId)?.capabilities?.queueing === true;
  const composerTask = profile?.tasks?.find((task) => task.threadId === threadId);
  // Visible branch only: an approval left on an abandoned branch must not block the composer.
  const approvals = pendingApprovals(group ? group.messages : bot ? visibleMessages(bot) : []);
  const approval = approvals[0];
  // A Turn on card can wait while the person walks to their computer: they can still write meanwhile.
  const blocking = Boolean(approval && !approval.message.card?.computerAsk);
  const approvalBot = group
    ? members?.find((member) => member.id === approval?.message.from?.botId) ??
      members?.find((member) => member.id === groupBusyBotId)
    : state.bots.find((one) => one.id === approval?.message.inbox?.from.botId) ?? bot;
  const busyName = group
    ? (members?.find((b) => b.id === groupBusyBotId)?.name ??
      (groupWorking ? t("composer.busy.team") : t("composer.busy.aBot")))
    : (bot?.name ?? t("composer.busy.theBot"));
  const draftId = group
    ? `group:${group.id}:${group.threadId}`
    : `bot:${bot?.id ?? ""}:${bot?.threadId ?? ""}`;
  const [text, setText, attachments, setAttachments] = useComposerDraft(
    draftId,
    !group && bot ? `bot:${bot.id}` : undefined,
  );
  const oversize = useDraftOversize(draftId);
  const attachmentPending = useDraftAttachmentPending(draftId);
  const failedSends = useFailedComposerSends(draftId); const picks = mentionPicksFor(draftId);
  const [channelMode, setChannelMode] = useComposerChannelMode(draftId);
  const editText = useCallback(
    (next: string) => {
      markDraftEdited(draftId);
      setText(next);
    },
    [draftId, setText],
  );
  const editAttachments = useCallback(
    (next: SetStateAction<Attachment[]>) => {
      markDraftEdited(draftId);
      setAttachments(next);
    },
    [draftId, setAttachments],
  );
  const restoreDraft = useCallback(
    (sent: ComposerDraftSnapshot) => {
      if (recoverFailedComposerSend(sent) === "restored") {
        restoreMentionPicks(sent.draftId, sent.mentions); if (sent.reply) onRestoreReply?.(sent.reply, sent.threadId);
      }
    },
    [onRestoreReply],
  );
  const addAttachments = useCallback(
    (next: Attachment[]) => appendDraftAttachments(draftId, next),
    [draftId],
  );
  const removeAttachment = useCallback(
    (id: string) => {
      const removed = attachments.find((attachment) => attachment.id === id);
      if (removed?.kind === "image") releaseAttachmentImagePreview(removed);
      if (removed) discardUnsentUpload(removed);
      editAttachments((prev) => prev.filter((attachment) => attachment.id !== id));
    },
    [attachments, editAttachments],
  );
  const displayPasteInChatBox = useCallback(
    function displayPasteInChatBox(attachment: PasteAttachment) {
      if (attachment.text.length > DRAFT_MAX_CHARS) {
        dispatch({ type: "error", message: t("composer.error.pasteTooLarge", { chars: attachment.text.length.toLocaleString() }) });
        return;
      }
      const nextText = appendPastedText(text, attachment.text);
      editText(nextText);
      editAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
      setCaret(nextText.length);
      setDismissedAt(null);
      requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus();
        input.setSelectionRange(nextText.length, nextText.length);
      });
    },
    [text, editText, editAttachments],
  );
  // 本机系统识别优先；没有它但配了 MOSS 密钥时，麦克风改走云端转写。
  // The account's speech capability can arrive after the first render. Never hide or disable one-shot voice just
  // because that cached status was still cold: the transcription route itself is authoritative and gives clear errors.
  const cloudDictation = !capabilities.dictation.available;
  const { recording, voicePhase, voiceLevel, voiceHeard, voiceElapsedMs, speechError, speechAction, toggle: toggleMic, stop: stopDictation } = useComposerDictation({
    draftId, text, onText: editText, available: capabilities.dictation.available || cloudDictation, cloud: cloudDictation, needsSetup: !capabilities.dictation.available && !cloudDictation,
  });
  const [caret, setCaret] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const tall = useTallPill(shellRef, simpleDock);
  const multiline = simpleDock && (tall || text.includes("\n"));
  const [highlight, setHighlight] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [dismissedSlashAt, setDismissedSlashAt] = useState<number | null>(null);
  const [dismissedHashAt, setDismissedHashAt] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stacked = useStackedField(inputRef, advanced && !singleRow, text);
  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;
  const caretRef = useRef(0);
  caretRef.current = caret;
  const refocusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerShouldRefocus(document.activeElement, input)) return;
      const at = Math.min(caretRef.current, input.value.length);
      input.focus();
      input.setSelectionRange(at, at);
    });
  }, []);
  // Touch screens are skipped: focusing there pops the on-screen keyboard over the conversation.
  useEffect(() => {
    if (window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerTakesFocusOnOpen(document.activeElement, input)) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const replyToId = replyTo?.id ?? null;
  const focusedReplyRef = useRef(replyToId);
  useEffect(() => {
    const previous = focusedReplyRef.current;
    focusedReplyRef.current = replyToId;
    if (!replyTargetTakesFocus(previous, replyToId)) return;
    if (window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerTakesFocusOnOpen(document.activeElement, input)) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [replyToId]);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const commandListRef = useRef<HTMLDivElement>(null);

  const botImageCapabilities = (candidate?: Bot) =>
    candidate
      ? state.instances.find((i) => i.instanceId === candidate.modelSelection.instanceId)?.capabilities
      : undefined;
  const botSupportsImages = (candidate?: Bot) =>
    capabilitiesAcceptImages(botImageCapabilities(candidate), candidate?.modelSelection.model);
  const botNeedsImageOcr = (candidate?: Bot) =>
    capabilitiesNeedImageOcr(botImageCapabilities(candidate), candidate?.modelSelection.model);
  const imageTargetsMatch = (
    supports: (candidate?: Bot) => boolean,
    message: string,
    mode: "chat" | "goal",
  ) => {
    if (!group) return supports(bot);
    if (mode === "goal") {
      return supports(goalCoordinatorForComposer(message, members ?? [], group, picks.ids(message)) ?? undefined);
    }
    const route = roomRouteForComposer(message, members ?? [], group, picks.ids(message));
    return route.ambiguous || (route.responders.length > 0 && route.responders.every(supports));
  };
  const imageTargetsSupport = (message: string, mode: "chat" | "goal") => imageTargetsMatch(botSupportsImages, message, mode);
  /** 能发，但这一轮会先转文字；附件区提前说明，别让用户以为图片原样发出去了。 */
  const imageTargetsNeedOcr = (message: string, mode: "chat" | "goal") => imageTargetsMatch(botNeedsImageOcr, message, mode);
  const typedGoalText = !group?.dm ? goalTextFromComposer(text) : null;
  const effectiveText = typedGoalText ?? text;
  const effectiveChannelMode = typedGoalText !== null ? "goal" : channelMode;
  const engineSupportsImages = imageTargetsSupport(effectiveText, effectiveChannelMode);

  const slash = composerSlashTrigger(text, caret);
  const hash = composerHashTrigger(text, caret);
  const slashOpen = Boolean(slash && slash.start !== dismissedSlashAt);
  const hashOpen = Boolean(hash && hash.start !== dismissedHashAt);
  const keywordTrigger = hashOpen ? hash : slashOpen ? slash : null;
  const keywordKind: "/" | "#" = hashOpen ? "#" : "/";
  const locale = activeLocale();
  // Loaded for the whole composer session so completed /skill tokens stay coloured after the menu closes.
  const slashSkills = useSlashSkills(group ? undefined : bot?.id, threadId, true);
  const pluginOptions = useSlashPlugins(group ? undefined : bot, Boolean(keywordTrigger));
  const canLearn = skillAuthoringEnabled(state.config) &&
    (group ? (members ?? []).some((member) => supportsAgents(state.instances, member)) : supportsAgents(state.instances, bot));
  const commandCandidates = useMemo(() => {
    if (!keywordTrigger) return [];
    const available: ComposerSlashCommand[] = [];
    if (keywordKind === "/") {
      const builtIns = keywordTrigger.start === 0; // Built-in commands only work at the start of a message; skills and plugins can be named anywhere.
      if (builtIns && !group?.dm) available.push({
        kind: "command",
        id: "goal",
        label: "/goal",
        description: t(group ? "composer.command.goalDesc" : "composer.command.goalBotDesc"),
      });
      if (builtIns && canLearn) {
        available.push({
          kind: "command",
          id: "learn",
          label: "/learn",
          description: t("composer.command.learnDesc"),
        });
      }
      if (builtIns && !group && supportsAgents(state.instances, bot)) available.push({
        kind: "command",
        id: "setup",
        label: "/setup",
        description: t("composer.command.setupDesc"),
      });
      available.push(...skillSlashCommands(slashSkills));
    }
    available.push(...pluginSlashCommands(pluginOptions.map((plugin) => ({ name: plugin.name, description: t("composer.command.pluginDesc"), ...(plugin.displayName ? { displayName: plugin.displayName } : {}) }))));
    return available.filter((command) => slashCommandMatches(command, keywordTrigger.query));
  }, [keywordTrigger, keywordKind, group, bot, canLearn, state.instances, locale, slashSkills, pluginOptions]);
  const commandPickerOpen = commandCandidates.length > 0;

  const mention = mentionQueryAt(text, caret); const teammates = useTeammates(); const viewer = useViewerEmail();
  const candidates = useMemo(() => {
    if (!mention || mention.start === dismissedAt) return [];
    const pool: MentionChoice[] = group
      ? [
          ...(!group.dm ? [{ id: "__everyone__", name: "everyone" }] : []),
          ...(members ?? []).map((member) => ({ id: member.id, name: member.name, bot: member })),
        ]
      : state.bots
          .filter((member) => member.id !== bot?.id && !member.hidden && !hiddenFromSidebar(member, viewer))
          .map((member) => ({ id: member.id, name: member.name, bot: member }));
    return mentionChoicesForQuery([...pool, ...teammateChoices(teammates.people), DEVS_CHOICE], mention.query);
  }, [mention, dismissedAt, state.bots, bot?.id, group, members, teammates, viewer]);
  const mentionEveryoneCount = (members ?? []).filter((member) => !member.hidden).length;
  const mentionPickerOpen = candidates.length > 0;
  const commandMotion = useMenuMotion(commandPickerOpen);
  const mentionMotion = useMenuMotion(mentionPickerOpen);

  useEffect(
    () => setHighlight(0),
    [mention?.start, mention?.query, slash?.start, slash?.query, hash?.start, hash?.query],
  );

  useEffect(() => {
    if (!commandPickerOpen) return;
    setHighlight((current) => Math.min(current, commandCandidates.length - 1));
  }, [commandCandidates.length, commandPickerOpen]);

  useEffect(() => {
    if (!commandPickerOpen) return;
    commandListRef.current
      ?.querySelector<HTMLElement>(`[data-command-index="${highlight}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight, commandPickerOpen]);

  useEffect(() => {
    if (!mentionPickerOpen) return;
    mentionListRef.current
      ?.querySelector<HTMLElement>(`[data-mention-index="${highlight}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight, mentionPickerOpen]);

  const pickMention = (peer: MentionChoice) => {
    if (!mention) return;
    const after = text.slice(caret);
    const next = `${text.slice(0, mention.start)}@${peer.name} ${after}`;
    picks.pick(peer); editText(next);
    const newCaret = mention.start + peer.name.length + 2;
    setCaret(newCaret);
    setDismissedAt(mention.start);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(newCaret, newCaret);
    });
  };

  const pickCommand = (command: ComposerSlashCommand | undefined) => {
    if (!keywordTrigger || !command) return;
    const spaceAfter = /^\s/.test(text.slice(keywordTrigger.end)) ? "" : " ";
    const replacement = command.kind === "skill" || command.kind === "plugin" ? `${command.label}${spaceAfter}`
      : command.id === "learn" ? "/learn " : command.id === "setup" ? "/setup " : "";
    const next = replaceComposerTrigger(text, keywordTrigger, replacement);
    editText(next.text);
    setCaret(next.caret);
    if (keywordKind === "#") setDismissedHashAt(keywordTrigger.start); else setDismissedSlashAt(keywordTrigger.start);
    setChannelMode(command.kind === "command" && command.id === "goal" ? "goal" : "chat");
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };
  const teachTask = () => {
    const learn = "/learn ";
    editText(learn + text.replace(/^\/learn\s*/, "").trimStart());
    setCaret(learn.length);
    setChannelMode("chat");
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(learn.length, learn.length); });
  };

  const pendingCount = (state.pendingQueued[threadId] ?? []).length;
  const queuedMessages = state.pendingQueued[threadId] ?? [];
  const canSteerQueued = composerCanSteerQueuedMessages(
    busy,
    locked,
    pendingCount,
    blocking,
  );
  const [steering, setSteering] = useState(false);
  const interruptTurn = () => {
    // Stop must also empty the queue. A queued message starts the moment the running turn ends, so stopping
    // only the turn reads as "Stop did nothing" — the next message is already on screen before the click lands.
    // Each cancel hands its words back to the composer (editQueued does the same for one), so nothing is lost.
    if (bot) {
      for (const item of queuedMessages) {
        dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId: item.queueId });
      }
    }
    if (group) dispatch({ type: "interruptGroup", groupId: group.id, threadId });
    else if (bot) dispatch({ type: "interrupt", botId: bot.id, threadId });
  };
  const queueHeadId = queuedMessages[0]?.queueId;
  const steerQueued = () => {
    if (!queueHeadId) return;
    setSteering(true);
    const settle = () => setSteering(false);
    if (group && canSteer) {
      dispatch({ type: "steerGroupQueued", groupId: group.id, threadId, queueId: queueHeadId, onError: settle, onSettled: settle });
    } else if (group) {
      dispatch({ type: "interruptGroup", groupId: group.id, threadId, onError: settle });
    } else if (bot && canSteer) {
      dispatch({ type: "steerQueued", botId: bot.id, threadId, queueId: queueHeadId, onError: settle, onSettled: settle });
    } else if (bot) {
      dispatch({ type: "interrupt", botId: bot.id, threadId, onError: settle });
    }
  };
  useEffect(() => setSteering(false), [threadId, queueHeadId]);
  // Only a confirmed removal hands the words back, so a message that already drained into a turn is never resent.
  const editQueued = (queueId: string) => {
    const queued = queuedMessages.find((item) => item.queueId === queueId);
    if (!queued) return;
    const targetDraftId = draftId;
    const onCancelled = () => {
      const cited = splitTranscriptCitations(queued.text);
      if (cited.display) prependComposerDraft(targetDraftId, cited.display);
      appendDraftAttachments(targetDraftId, cited.citations);
      if (targetDraftId !== draftIdRef.current) return;
      requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus();
        input.setSelectionRange(cited.display.length, cited.display.length);
      });
    };
    if (group) dispatch({ type: "cancelGroupQueued", groupId: group.id, threadId, queueId, onCancelled });
    else if (bot) dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId, onCancelled });
  };
  const steerAgainUntilRef = useRef(0);
  const prevPendingCountRef = useRef(pendingCount);
  useEffect(() => {
    const expiresAt = doubleEnterSteerWindowExpiresAt(
      prevPendingCountRef.current,
      pendingCount,
      busy,
      canSteer,
    );
    if (expiresAt !== null) steerAgainUntilRef.current = expiresAt;
    prevPendingCountRef.current = pendingCount;
  }, [pendingCount, busy, canSteer]);
  useEffect(() => {
    if (!busy || pendingCount === 0) {
      setSteering(false);
      return;
    }
    if (!steering) return;
    const timeout = window.setTimeout(() => setSteering(false), 20_000);
    return () => window.clearTimeout(timeout);
  }, [busy, pendingCount, steering]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const shotBusy = useRef(false);
  const modeBot = group ? undefined : bot;
  const { choice: approvalChoice, dialogs: approvalDialogs } = useThreadApproval(modeBot);
  const uploadImage = useCallback(async (file: File): Promise<Attachment | null> => {
    const optimistic = optimisticImageAttachment(file);
    if (!optimistic) return null;
    appendDraftAttachments(draftId, [optimistic]);
    try {
      const completed = await imageAttachmentFromFile(file, optimistic);
      if (!completed) {
        replaceDraftAttachment(draftId, optimistic.id, null);
        releaseAttachmentImagePreview(optimistic);
        return null;
      }
      handoffAttachmentImagePreview(completed.path, completed.previewUrl);
      if (!replaceDraftAttachment(draftId, optimistic.id, completed)) {
        releaseAttachmentImagePreview(completed);
      }
      return null;
    } catch (error) {
      replaceDraftAttachment(draftId, optimistic.id, null);
      releaseAttachmentImagePreview(optimistic);
      throw error;
    }
  }, [draftId]);
  const pickFiles = async (picked: FileList | null) => {
    if (!picked?.length) return;
    changeDraftAttachmentPending(draftId, true);
    try {
      const { attachments: added, notice } = await intakeFiles(Array.from(picked), {
        allowImages: engineSupportsImages,
        getPath: pathForFile,
        uploadImage,
        imageSlots: imageSlotsLeft(attachments),
        imageBytes: imageBytesLeft(attachments),
      });
      if (added.length) addAttachments(added);
      if (notice) setAttachmentNotice(notice);
      else if (added.some((attachment) => attachment.kind === "image") && imageTargetsNeedOcr(effectiveText, effectiveChannelMode)) {
        setAttachmentNotice(t("composer.imageOcrHint"));
      }
    } finally {
      changeDraftAttachmentPending(draftId, false);
    }
    refocusInput();
  };

  const acceptQuickShot = async (shot: { dataUrl: string } | null) => {
    if (!shot?.dataUrl || locked || busy) return;
    try {
      const blob = quickShotBlobFromDataUrl(shot.dataUrl);
      const file = new File([blob], `mengbot-screenshot-${Date.now()}.png`, { type: "image/png" });
      const transfer = new DataTransfer(); transfer.items.add(file);
      await pickFiles(transfer.files);
    } catch { setAttachmentNotice(t("composer.quickShot.failed")); }
  };
  const acceptShotRef = useRef<(shot: { dataUrl: string } | null) => Promise<void>>(async () => {});
  acceptShotRef.current = acceptQuickShot;

  const captureShot = async () => {
    if (shotBusy.current || locked || busy) return;
    const api = window.ogb?.quickShot;
    if (!api) { setAttachmentNotice(t("composer.quickShot.failed")); return; }
    shotBusy.current = true;
    try {
      const shot = await api.capture();
      // null means the person cancelled or closed the native snipping overlay; only an actual error shows a notice.
      if (shot) await acceptShotRef.current(shot);
    } catch { setAttachmentNotice(t("composer.quickShot.failed")); }
    finally { shotBusy.current = false; }
  };

  // Alt+A opens one native overlay for both screenshots and recording; screenshots arrive here, while recording lives in
  // the overlay's toolbar ("● 录屏") and only reports its saved file path / failures back to this notice. Alt+V stays app-local for one-shot dictation.
  useEffect(() => {
    const bridge = window.ogb;
    if (!bridge) return;
    const offShot = bridge.quickShot?.onShortcut((shot) => { if (shot) void acceptShotRef.current(shot); });
    // A finished recording becomes an ordinary local-path attachment in the composer (the same "file" attachment a
    // local drop produces), waiting for the person to send. The saved file always stays in Videos/MengBot and its path is
    // in the notice; if it cannot be attached the notice says so instead of pretending it was.
    const offRecordSaved = bridge.quickRecord?.onSaved((info) => {
      if (!info?.path) return;
      const path = info.path;
      const fallback = info.format === "webm" || (!info.format && /^video\/webm/i.test(info.mimeType || ""));
      const name = info.name || path.split(/[\\/]/).pop() || "MengBot-recording";
      const size = Number.isFinite(Number(info.bytes)) ? Number(info.bytes) : 0;
      if (locked) { setAttachmentNotice(t("composer.quickRecord.savedOnly", { path })); return; }
      if (size > RECORDING_ATTACHMENT_MAX_BYTES) { setAttachmentNotice(t("composer.quickRecord.tooLarge", { path })); return; }
      const already = attachments.some((attachment) => attachment.kind === "file" && attachment.path === path);
      if (!already) addAttachments([fileAttachment(name, path, size)]);
      // Real output facts reported by the recorder/exporter: e.g. 1920×1080 · 30fps · 高清 · H.264 CRF17 medium.
      const detail = [
        info.width && info.height ? `${info.width}×${info.height}` : "",
        info.fps === 30 || info.fps === 60 ? `${info.fps}fps` : "",
        info.qualityLabel || "",
        info.format === "mp4" && info.preset && Number.isFinite(info.crf) ? `H.264 CRF${info.crf} ${info.preset}` : "",
      ].filter(Boolean).join(" · ");
      setAttachmentNotice(t(fallback ? "composer.quickRecord.savedFallback" : "composer.quickRecord.saved", { path, detail }));
    });
    const offRecordFailed = bridge.quickRecord?.onFailed((info) => setAttachmentNotice(t(info?.code === "unsupported-platform" ? "composer.quickRecord.unsupported" : info?.code === "invalid-size" ? "composer.quickRecord.recordingTooLarge" : info?.code === "busy" ? "composer.quickRecord.busy" : "composer.quickRecord.failed")));
    const offVoice = bridge.onVoiceShortcut?.(() => {
      if (!locked && !busy) toggleMic();
    });
    return () => { offShot?.(); offVoice?.(); offRecordSaved?.(); offRecordFailed?.(); };
  }, [toggleMic, locked, busy, capabilities.dictation.available, cloudDictation, attachments, addAttachments]);

  const hasContent = Boolean(effectiveText.trim()) || attachments.length > 0;
  const onCall = useOnCall();
  const media = useLiveMedia();
  const callTarget = group?.id ?? bot?.id;
  const calling = callTarget !== undefined && (onCall === callTarget || (isLiveCallRunning(media.phase) && media.botId === callTarget));
  // Stop belongs to an active turn only. Waiting on teammates is not one: there the round button sends, and the copy
  // says the bot is waiting, so a press never sits on a turn that does not exist.
  const stoppable = busy;
  // Simple mode's round button is the call, Send while there is text, and Stop while the bot works.
  const stopInSlot = simpleDock && stoppable && !locked && !hasContent && !calling;
  const callShown = !simpleDock || (!hasContent && !stopInSlot);
  const slot = slotColors(bot?.color, Boolean(group));
  // A one-to-one bot at work: Enter does the chosen follow-up and Ctrl/⌘ with it the other one. Rooms keep their own queue.
  const followUpFor = (alternate: boolean) => resolveFollowUp({ running: busy && !group && Boolean(bot), alternate, preferred: followUpDefault, canSteer }) ?? undefined;
  const steersNow = group ? canSteer : followUpFor(false) === "steer";
  const sendNames = sendLabels({ simple: !advanced, busy, canSteer: steersNow, name: busyName, sendLabel });
  const retryFailedSend = (failed: FailedComposerSend) => {
    const failedMode = failed.channelMode ?? "chat";
    if (failed.requestText.includes("<attached-image ") && !imageTargetsSupport(failed.requestText, failedMode)) {
      dispatch({ type: "error", message: t("composer.error.noImages") });
      return;
    }
    forgetFailedComposerSend(draftId, failed.id);
    const retry = {
      sendId: failed.sendId,
      text: failed.requestText,
      replyToId: failed.replyToId,
      threadId: failed.threadId, mentions: failed.mentions,
      onError: () => {
        rememberFailedComposerSend(draftId, {
          sendId: failed.sendId,
          text: failed.text,
          requestText: failed.requestText,
          replyToId: failed.replyToId,
          threadId: failed.threadId, mentions: failed.mentions,
          channelMode: failed.channelMode,
        });
      },
    };
    if (group) {
      dispatch({ type: "sendGroup", groupId: group.id, mode: failedMode, ...retry });
    } else if (bot) {
      dispatch({ type: "send", botId: bot.id, mode: failedMode, ...retry });
    }
  };
  const send = (followUp: FollowUp | undefined = followUpFor(false)) => {
    if (locked || attachmentPending) return;
    if (
      attachments.some((attachment) => attachment.kind === "image") &&
      !imageTargetsSupport(effectiveText, effectiveChannelMode)
    ) {
      dispatch({ type: "error", message: t("composer.error.noImages") });
      return;
    }
    const composed = withReferenceTokens(composeMessage(serializeThreadRefs(effectiveText, threads, currentBotId), attachments), referenceTokens);
    if (!composed) return;
    stopDictation();
    const body = restoredRequestText(draftId) ?? composed;
    const dataContext = dataContextFor(body, state.computerOpen ? state.dataView : null, !group && bot ? { botId: bot.id, threadId } : undefined);
    const sentDraft: ComposerDraftSnapshot = {
      draftId,
      revision: draftRevision(draftId),
      sendId: restoredSendId(draftId) ?? randomUuid(),
      text,
      requestText: body,
      attachments: [...attachments],
      reply: replyTo ?? null,
      replyToId: replyTo?.id,
      threadId,
      channelMode: effectiveChannelMode, mentions: picks.ids(body),
    };
    if (group) {
      dispatch({
        type: "sendGroup",
        groupId: group.id,
        text: body,
        sendId: sentDraft.sendId,
        replyToId: replyTo?.id,
        threadId,
        mode: effectiveChannelMode, mentions: sentDraft.mentions,
        onError: () => restoreDraft(sentDraft),
      });
      roomMessageSent(effectiveChannelMode, busy);
    } else if (bot) {
      const points = effectiveChannelMode === "goal" ? null : takePointedChips(threadId);
      dispatch({
        type: "send", botId: bot.id, text: body, sendId: sentDraft.sendId, replyToId: replyTo?.id, threadId, dataContext, mode: effectiveChannelMode, mentions: sentDraft.mentions,
        ...(points ? { pointed: points.pointed } : {}), ...(followUp ? { followUp } : {}),
        onError: () => { points?.restore(); restoreDraft(sentDraft); },
      });
      directMessageSent(state.instances, bot.modelSelection?.instanceId, busy && followUp !== "steer");
    }
    setText("");
    setAttachments([]); picks.clear();
    onConsumeReply?.();
    setChannelMode("chat");
    if (group || bot) onSent?.();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const imageFiles = clipboardImageFiles(e.clipboardData);
    if (imageFiles.length > 0 || clipboardHasImages(e.clipboardData)) {
      e.preventDefault();
      if (!engineSupportsImages) {
        dispatch({
          type: "error",
          message: t("composer.error.noImages"),
        });
        return;
      }
      if (!imageFiles.length) {
        dispatch({ type: "error", message: t("composer.error.clipboardImage") });
        return;
      }
      const kept = imagesThatFit(imageFiles, imageSlotsLeft(attachments), setAttachmentNotice, imageBytesLeft(attachments));
      if (kept.length && imageTargetsNeedOcr(effectiveText, effectiveChannelMode)) {
        setAttachmentNotice(t("composer.imageOcrHint"));
      }
      changeDraftAttachmentPending(draftId, true);
      void (async () => {
        try {
          const results = await Promise.allSettled(kept.map(uploadImage));
          for (const result of results) {
            if (result.status === "rejected") {
              dispatch({
                type: "error",
                message: result.reason instanceof Error ? result.reason.message : "image upload failed",
              });
            }
          }
        } finally {
          changeDraftAttachmentPending(draftId, false);
        }
      })();
      return;
    }
    const pasted = e.clipboardData.getData("text/plain");
    if (pasted.length > DRAFT_MAX_CHARS) {
      e.preventDefault();
      dispatch({ type: "error", message: t("composer.error.pasteTooLarge", { chars: pasted.length.toLocaleString() }) });
      return;
    }
    const reference = threadTokenFromPaste(pasted, threads, currentBotId);
    if (reference) {
      e.preventDefault();
      const start = e.currentTarget.selectionStart ?? text.length;
      const end = e.currentTarget.selectionEnd ?? start;
      const { lead, trail } = threadTokenSpacing(text, start, end);
      const token = lead + reference.token + trail;
      editText(text.slice(0, start) + token + text.slice(end));
      const at = start + token.length;
      setCaret(at);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(at, at);
      });
      return;
    }
    if (!isLongPaste(pasted)) return;
    e.preventDefault();
    const start = e.currentTarget.selectionStart;
    const end = e.currentTarget.selectionEnd;
    if (start !== end) {
      editText(`${text.slice(0, start)}${text.slice(end)}`);
      setCaret(start);
    }
    editAttachments((prev) => [...prev, pasteAttachment(pasted)]);
  };

  const toggleGoal = () => {
    markDraftEdited(draftId);
    if (typedGoalText !== null) {
      const nextCaret = Math.max(0, caret - (text.length - typedGoalText.length));
      editText(typedGoalText);
      setCaret(nextCaret);
      setChannelMode("chat");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(nextCaret, nextCaret);
      });
      return;
    }
    setChannelMode((current) => current === "goal" ? "chat" : "goal");
  };
  const goal = !group?.dm ? { on: effectiveChannelMode === "goal", onToggle: toggleGoal, solo: !group } : undefined;

  return (
    <div className={cn("pointer-events-none relative px-5", simpleDock ? "pb-4" : "pb-3")}>
      {oversize && (
        <div className="pointer-events-auto mb-2 flex w-full items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[12px] text-warning">
          <span className="min-w-0 flex-1">{t("composer.draftTooLarge", { chars: oversize.chars.toLocaleString() })}</span>
          <button type="button" className="shrink-0 underline" onClick={() => downloadDraftText(draftId)}>{t("composer.draftDownload")}</button>
          <button type="button" className="shrink-0 underline" onClick={() => clearComposerDraft(draftId)}>{t("composer.draftDiscard")}</button>
        </div>
      )}
      {speechError && (
        <div className="pointer-events-auto mb-2 flex w-full items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[12px] text-warning">
          <span className="min-w-0 flex-1">{speechError}</span>
          {speechAction && (
            <button
              type="button"
              onClick={() => { void openExternalLink(speechAction.href); }}
              className="shrink-0 rounded-md px-2 py-0.5 font-medium underline underline-offset-2"
            >
              {speechAction.label}
            </button>
          )}
        </div>
      )}
      <div className="pointer-events-auto relative w-full">
        {failedSends.map((failed) => (
          <div
            key={failed.id}
            className="mb-2 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger"
          >
            <span className="min-w-0 flex-1 truncate">
              {t("composer.failed.notSent", {
                text: failed.text.trim() || t("composer.failed.attachment"),
              })}
            </span>
            <button
              type="button"
              onClick={() => retryFailedSend(failed)}
              className="shrink-0 rounded px-2 py-1 font-medium hover:bg-danger/10"
            >
              {t("chat.retry")}
            </button>
            <button
              type="button"
              onClick={() => forgetFailedComposerSend(draftId, failed.id)}
              aria-label={t("composer.failed.dismissAria")}
              title={t("composer.failed.dismiss")}
              className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-danger/10"
            >
              <X size={13} strokeWidth={2.5} />
            </button>
          </div>
        ))}
        <SlashCommandMenu listRef={commandListRef} motion={commandMotion} commands={commandCandidates} trigger={keywordKind} highlight={highlight}
          onPick={pickCommand} onHighlight={setHighlight} />
        <MentionMenu listRef={mentionListRef} motion={mentionMotion} choices={candidates} highlight={highlight}
          everyoneCount={mentionEveryoneCount} onPick={pickMention} onHighlight={setHighlight} />
        {approval && (
          <div className={cn("mb-2 overflow-hidden rounded-[24px]", ELEVATED_CARD)}>
            <PendingApprovalPanel
              key={approval.requestId}
              pending={approval}
              botName={approvalBot?.name} asker={approvalBot}
              count={approvals.length}
              index={0}
              locale={activeLocale()}
              actions={<PendingApprovalActions part="primary" pending={approval} threadId={threadId} bot={approvalBot} onCancelTurn={interruptTurn} />}
              more={approval.message.inbox ? undefined : <PendingApprovalActions part="more" pending={approval} threadId={threadId} bot={approvalBot} onCancelTurn={interruptTurn} />}
            />
          </div>
        )}
        {!group && <PointedChips threadId={threadId} />}{!group && bot && <SetupRequestChip bot={bot} threadId={threadId} />}
        <ComposerAttachments
          items={attachments}
          onAdd={addAttachments}
          onRemove={removeAttachment}
          onChangeCitation={(citation: CitationAttachment) => editAttachments((current) => current.map((attachment) => attachment.id === citation.id ? citation : attachment))}
          onDisplayInChatBox={displayPasteInChatBox}
          allowImages={engineSupportsImages}
          notice={attachmentNotice}
          onNotice={setAttachmentNotice}
          onPendingChange={(pending) => changeDraftAttachmentPending(draftId, pending)}
          uploadImage={uploadImage}
        />
        <QueuedComposerMessages
          items={queuedMessages}
          oneThreadPerBot={state.config?.cloudStarter === true}
          onSeePlans={() => dispatch({ type: "toggleAppSettings", open: true, section: "cloudAccount" })}
          onSteer={canSteerQueued ? steerQueued : undefined}
          steerInterrupts={!canSteer}
          steerMode={group ? "next" : "all"}
          steering={steering}
          onCancel={(queueId) => {
            if (group) dispatch({ type: "cancelGroupQueued", groupId: group.id, threadId, queueId });
            else if (bot) dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId });
          }}
          onEdit={locked ? undefined : editQueued}
        />
        <div className="relative">
          {/* Plain canvas behind the composer and the strip below it, so the transcript ends at the composer
              with no fade. Simple mode starts it at the composer's top edge, Advanced at its middle. */}
          <div
            aria-hidden
            data-composer-backdrop
            className={cn("pointer-events-none absolute -left-5 -right-5 bg-app", advanced ? "-bottom-3 top-1/2" : cn("top-0", simpleDock ? "-bottom-4" : "-bottom-3"))}
          />
        {topSlot}
        <div ref={shellRef} data-tour="composer" data-multiline={multiline ? "" : undefined} className={cn("@container/composer relative z-[1]", singleRow ? "flex items-end gap-2" : simpleDock ? cn(SIMPLE_COMPOSER, multiline ? "rounded-[18px]" : "rounded-[22px]") : cn("rounded-2xl px-2 py-1.5", ELEVATED_FLOAT))}>
        {singleRow && !locked && (
          <div className="flex shrink-0 items-center">
            <PhonePlus
              onAttach={() => fileInput.current?.click()}
              goal={goal}
              teach={canLearn ? teachTask : undefined}
              approval={approvalChoice && modeBot && { name: modeBot.name, choice: approvalChoice }}
              callBotId={bot && !group ? bot.id : undefined}
              place={modeBot && !remoteClient && advanced ? {
                bot: modeBot,
                task: composerTask,
                disabled: Boolean(modeBot.busy),
                onPin: (surface) => dispatch({ type: "updateTask", botId: modeBot.id, threadId: modeBot.threadId, patch: { surface } }),
              } : undefined}
            />
          </div>
        )}
        <div className={singleRow ? cn("min-w-0 flex-1 rounded-[26px] px-3 py-1.5", ELEVATED_FLOAT) : "contents"}>
        {replyTo && <ComposerReplyStrip message={replyTo} fallbackName={bot?.name} onClear={onClearReply} />}
        <div data-composer-row className={cn("flex items-end", simpleDock ? "gap-1.5" : "gap-1", !singleRow && !simpleDock && "@max-[30rem]/composer:flex-wrap", stacked && "flex-wrap")}>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void pickFiles(e.target.files);
              // Reset so picking the same file again still fires onChange.
              e.target.value = "";
            }}
          />
          {!locked && !singleRow && (
            <div className={cn("flex items-center gap-1", simpleDock ? "shrink-0" : "flex-wrap")}>
              {simpleDock && <ComposerPlusMenu onAttach={() => fileInput.current?.click()} goal={goal} teach={canLearn ? teachTask : undefined} />}
              {advanced && <button
                type="button"
                onClick={() => fileInput.current?.click()}
                aria-label={t("composer.attach")}
                title={t("composer.attach")}
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-control hover:text-ink"
              >
                <Paperclip size={16} strokeWidth={1.75} absoluteStrokeWidth />
              </button>}
              {!locked && !busy && window.ogb?.quickShot && (
                <button
                  type="button"
                  onClick={() => { void captureShot(); }}
                  aria-label={t("composer.quickShot.attach")}
                  title={t("composer.quickShot.attach")}
                  data-quick-shot-trigger
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-control hover:text-ink"
                >
                  <Camera size={16} strokeWidth={1.75} absoluteStrokeWidth />
                </button>
              )}
              {advanced && canLearn && <TeachTaskButton onClick={teachTask} />}
              {/* Simple mode shows a mode's chip only while it is on, so a choice made in the + menu or the bot panel stays in view. */}
              {goal && (advanced || goal.on) && <GoalToggle {...goal} compact={simpleDock} />}
              {advanced && approvalChoice && <ApprovalModeSelector {...approvalChoice} />}
              {simpleDock && approvalChoice && profile && bot && approvalModeFor(bot) !== approvalModeFor(profile) && <ApprovalChip choice={approvalChoice} />}
              {modeBot && !remoteClient && advanced && (
                <PlaceChip
                  bot={modeBot}
                  task={composerTask}
                  live={Boolean(modeBot.busy)}
                  disabled={Boolean(modeBot.busy)}
                  onPin={(surface) => dispatch({ type: "updateTask", botId: modeBot.id, threadId: modeBot.threadId, patch: { surface } })}
                />
              )}
            </div>
          )}
          {referenceChips && (
            <div data-composer-references className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 self-center">{referenceChips}</div>
          )}
          <MentionTextarea
          wrapperClassName={singleRow || simpleDock ? undefined : cn("@max-[30rem]/composer:order-first @max-[30rem]/composer:basis-full", stacked && "order-first basis-full")}
          inputRef={inputRef}
          peers={[...(group ? members ?? [] : state.bots.filter((member) => member.id !== bot?.id)), ...teammates.peers]}
          everyone={Boolean(group && !group.dm)}
          dir="auto"
          rows={1}
          plugins={pluginOptions}
          skills={slashSkills}
          value={text}
          onChange={(e) => {
            if (recording) stopDictation();
            editText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setDismissedAt(null);
            setDismissedSlashAt(null);
            setDismissedHashAt(null);
          }}
          onPaste={handlePaste}
          onKeyUp={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          onKeyDown={(e) => {
            // An input method's confirming Enter and arrows pick its own candidates, not a mention or command.
            if (imeComposing(e.nativeEvent)) return;
            if (commandPickerOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const delta = e.key === "ArrowDown" ? 1 : -1;
                setHighlight((current) =>
                  (current + delta + commandCandidates.length) % commandCandidates.length,
                );
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pickCommand(commandCandidates[highlight]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDismissedSlashAt(keywordKind === "/" ? keywordTrigger?.start ?? null : null);
                setDismissedHashAt(keywordKind === "#" ? keywordTrigger?.start ?? null : null);
                return;
              }
            }
            if (mentionPickerOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const delta = e.key === "ArrowDown" ? 1 : -1;
                setHighlight((h) => (h + delta + candidates.length) % candidates.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pickMention(candidates[highlight]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDismissedAt(mention?.start ?? null);
                return;
              }
            }
            if (onClearReply && escapeCancelsReply(e.nativeEvent, { replying: Boolean(replyTo), recording })) {
              e.preventDefault();
              onClearReply();
              return;
            }
            if (e.key === "ArrowUp" && !hasContent && onEditLast) {
              e.preventDefault();
              onEditLast();
              return;
            }
            if (sendsMessage(e.nativeEvent, sendKey)) {
              e.preventDefault();
              if (
                canSteer &&
                doubleEnterSteersQueue(steerAgainUntilRef.current, Date.now(), pendingCount, hasContent)
              ) {
                steerAgainUntilRef.current = 0;
                steerQueued();
                return;
              }
              send(followUpFor(alternateSend(e.nativeEvent, sendKey)));
            }
            if (e.key === "Escape" && recording) stopDictation();
          }}
          // Not disabled during an upload: a disabled element drops keyboard focus for good. send() refuses while one
          // is pending.
          disabled={blocking || locked}
          aria-busy={bot?.awaitingThreadSnapshot || undefined}
          placeholder={oversize
            ? t("composer.draftTooLargePlaceholder", { chars: oversize.chars.toLocaleString() })
            : composerPlaceholder({
              simple: !advanced, locked: setupLocked, approval: blocking, attaching: attachmentPending, listening: recording,
              replying: Boolean(replyTo), busy, canSteer: steersNow, queued: pendingCount > 0, busyName, sendLabel, group, members: members ?? [],
              jevOn: jevRoomRoutingOn(state.config), router: decisionModelName(state.config), goal: channelMode === "goal", botName: bot?.name ?? "",
              setupHint: group ? null : setupRequestPlaceholder(bot, threadId),
            })}
          aria-label={t("composer.placeholder.bot", { name: group ? group.name : (bot?.name ?? "") })}
            className={cn(
              "block max-h-[9rem] w-full resize-none overflow-y-auto bg-transparent placeholder:text-ink-tertiary focus:outline-none",
              !simpleDock && "px-1 text-[15px]",
              simpleDock ? "min-h-7 px-0.5 py-1 text-[14px] leading-5" : "min-h-6 py-1 leading-6",
            )}
          />
          <div data-composer-actions className={cn("flex items-center", simpleDock ? "gap-2" : "gap-1", !singleRow && !simpleDock && "@max-[30rem]/composer:ml-auto", stacked && "ml-auto")}>
          {(simpleDock ? stoppable : busy) && !locked && (
          <button
            onClick={interruptTurn}
            aria-label={t("chat.stopTurn")}
            data-composer-stop={simpleDock ? (stopInSlot ? "slot" : "beside") : undefined}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full",
              !simpleDock ? "size-8 text-ink-secondary hover:bg-raised hover:text-ink"
                : stopInSlot ? cn("size-7", slot.button.className)
                : SIMPLE_CONTROL,
            )}
            style={stopInSlot ? slot.button.style : undefined}
            title={t("chat.stop")}
          >
            <Square size={simpleDock ? 10 : 14} className="fill-current" />
          </button>
        )}
        {bot && !group && (
          <button
            type="button"
            onClick={() => dispatch({ type: "updateBot", botId: bot.id, patch: { speakReplies: !bot.speakReplies } })}
            aria-label={bot.speakReplies ? t("composer.readAloud.disable") : t("composer.readAloud.enable")}
            aria-pressed={Boolean(bot.speakReplies)}
            title={`${bot.speakReplies ? t("composer.readAloud.onHint") : t("composer.readAloud.offHint")}${speechRouting.tts ? ` · ${t("speech.route.ttsShort")}: ${speechRouteText(speechRouting.tts)}` : ""}`}
            data-read-aloud-toggle
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full transition-colors",
              simpleDock ? "size-7" : "size-8",
              bot.speakReplies ? "bg-accent/15 text-accent hover:bg-accent/25" : "bg-control text-ink-secondary hover:bg-raised-hover hover:text-ink",
            )}
          >
            {bot.speakReplies ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
          </button>
        )}
        {!locked && !busy && (
          <button
            type="button"
            onClick={toggleMic}
            aria-label={`${recording ? t("composer.dictation.stop") : voicePhase === "transcribing" ? t("composer.dictation.transcribing") : t("composer.dictation.start")}${speechRouting.asr ? ` · ${t("speech.route.asrShort")}: ${speechRouteText(speechRouting.asr)}` : ""}`}
            title={`${recording ? t("composer.dictation.stopHint") : voicePhase === "transcribing" ? t("composer.dictation.transcribing") : t("composer.dictation.hintHotkey")}${speechRouting.asr ? ` · ${t("speech.route.asrShort")}: ${speechRouteText(speechRouting.asr)}` : ""}`}
            data-voice-input-trigger
            data-voice-phase={voicePhase}
            data-voice-heard={voiceHeard ? "true" : "false"}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full transition-colors",
              recording || voicePhase === "starting" || voicePhase === "transcribing" || voicePhase === "done"
                ? cn("gap-1.5 whitespace-nowrap px-2.5 text-[12px] font-medium", simpleDock ? "h-7" : "h-8")
                : simpleDock ? "size-7" : "size-8",
              recording ? "bg-danger/15 text-danger"
                : voicePhase === "done" ? "bg-success/15 text-success"
                : voicePhase === "starting" || voicePhase === "transcribing" ? "bg-raised text-ink-secondary"
                : advanced || singleRow ? "text-ink-secondary hover:bg-raised hover:text-ink" : SIMPLE_CONTROL,
            )}
          >
            {recording ? (
              <>
                <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-danger" aria-hidden="true" />
                <span className="flex h-4 shrink-0 items-center gap-[2px]" aria-hidden="true">
                  {[0.55, 0.9, 1.15, 0.75, 0.45].map((factor, index) => (
                    <span key={index} className="w-[2px] rounded-full bg-current" style={{ height: `${Math.max(3, Math.min(14, 3 + voiceLevel * 14 * factor))}px` }} />
                  ))}
                </span>
                <span>{voiceHeard ? t("composer.dictation.heard") : t("composer.dictation.listening")}</span>
                <span className="tabular-nums opacity-75">{`${String(Math.floor(voiceElapsedMs / 60_000)).padStart(2, "0")}:${String(Math.floor(voiceElapsedMs / 1_000) % 60).padStart(2, "0")}`}</span>
                <Square size={9} className="shrink-0 fill-current" aria-hidden="true" />
              </>
            ) : voicePhase === "starting" ? (
              <><LoaderCircle size={14} className="animate-spin" aria-hidden="true" /><span>{t("composer.dictation.opening")}</span></>
            ) : voicePhase === "transcribing" ? (
              <><LoaderCircle size={14} className="animate-spin" aria-hidden="true" /><span>{t("composer.dictation.transcribing")}</span></>
            ) : voicePhase === "done" ? (
              <><Check size={14} strokeWidth={2} aria-hidden="true" /><span>{t("composer.dictation.done")}</span></>
            ) : (
              <Mic size={16} strokeWidth={1.75} absoluteStrokeWidth className="[&_rect]:fill-current" />
            )}
          </button>
        )}
        {callShown && bot && !group && <CallButton bot={bot} placement="composer" fill={advanced || singleRow ? undefined : slot.fill} ink={slot.ink} inverse={singleRow} />}
        {callShown && group && !advanced && <GroupCallButton group={group} members={members ?? []} placement="composer" fill={slot.fill} ink={slot.ink} />}
        {hasContent && !locked && (
          <ComposerSendButton compact={simpleDock} waits={busy && !steersNow} label={sendNames.label} title={sendNames.title} look={slot.button}
            disabled={attachmentPending} onSend={(alternate) => send(followUpFor(alternate))} onChoose={send}
            menu={followUpFor(false) && { choices: followUpChoices(followUpDefault, canSteer), name: busyName, sendKey: sendLabel, alternateKey: alternateSendLabel(sendKey) }} />
          )}
          </div>
        </div>
        </div>
        </div>
        </div>
      </div>
      <div className="pointer-events-auto">
      {approvalDialogs}
      </div>
    </div>
  );
}
