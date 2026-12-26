// The one draft the Call settings dialog edits, seeded from the shared saved live settings and never kept as a second copy.
import { useCallback, useEffect, useMemo, useState } from "react";

import type { LiveCallFollowUp, LiveSettings, LiveVoiceTrack } from "../../../shared/live-call-wire";
import type { ResolvedLiveCallMemory } from "../../../shared/live-memory";
import {
  buildLiveSavePatch, initialLiveDraft, liveDraftSource, type EditableTrackRole, type LiveDraftState, type LiveSettingsSavePatch,
} from "./model";

export interface LiveSettingsDraftApi {
  draft: LiveDraftState;
  /** The exact PATCH body for the current edits, or null when nothing changed. */
  patch: LiveSettingsSavePatch | null;
  updateTrack: (track: LiveVoiceTrack, patch: Partial<EditableTrackRole>) => void;
  updateMemory: (patch: Partial<ResolvedLiveCallMemory>) => void;
  setAllowCallActions: (on: boolean) => void;
  setCallFollowUp: (mode: LiveCallFollowUp) => void;
  setReadTypedReplies: (on: boolean) => void;
  setIdleMinutes: (minutes: number) => void;
  /** Clears the dirty flags after a successful save; the next live update then reseeds from the saved answer. */
  markSaved: () => void;
}

/**
 * Holds one bot's editable draft, seeded from the shared live settings. It reseeds whenever the saved source changes
 * (a save from the dialog, another window, a fresh configStatus), so there is never a second lasting copy.
 */
export function useLiveSettingsDraft(live: LiveSettings, botId: string | undefined): LiveSettingsDraftApi {
  const source = liveDraftSource(live);
  const [draft, setDraft] = useState<LiveDraftState>(() => initialLiveDraft(live, botId));

  useEffect(() => {
    setDraft(initialLiveDraft(live, botId));
    // `source` captures every saved field the draft is seeded from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, botId]);

  const updateTrack = useCallback((track: LiveVoiceTrack, patch: Partial<EditableTrackRole>) => {
    setDraft((current) => ({
      ...current,
      tracks: { ...current.tracks, [track]: { ...current.tracks[track], ...patch } },
      dirtyRoles: true,
    }));
  }, []);

  const updateMemory = useCallback((patch: Partial<ResolvedLiveCallMemory>) => {
    setDraft((current) => ({ ...current, memory: { ...current.memory, ...patch }, dirtyRoles: true }));
  }, []);

  const setAllowCallActions = useCallback((on: boolean) => {
    setDraft((current) => ({ ...current, allowCallActions: on, dirtyAllow: true }));
  }, []);

  const setReadTypedReplies = useCallback((on: boolean) => {
    setDraft((current) => ({ ...current, readTypedReplies: on, dirtyRead: true }));
  }, []);

  const setCallFollowUp = useCallback((mode: LiveCallFollowUp) => {
    setDraft((current) => ({ ...current, callFollowUp: mode === "queue" ? "queue" : "steer", dirtyFollowUp: true }));
  }, []);

  const setIdleMinutes = useCallback((minutes: number) => {
    setDraft((current) => ({ ...current, idleMinutes: minutes, dirtyIdle: true }));
  }, []);

  const markSaved = useCallback(() => {
    setDraft((current) => ({ ...current, dirtyRoles: false, dirtyAllow: false, dirtyFollowUp: false, dirtyRead: false, dirtyIdle: false }));
  }, []);

  const patch = useMemo(() => buildLiveSavePatch(live, botId, draft), [live, botId, draft]);

  return { draft, patch, updateTrack, updateMemory, setAllowCallActions, setCallFollowUp, setReadTypedReplies, setIdleMinutes, markSaved };
}
