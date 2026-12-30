import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { withOpenSettings } from "@/components/OpenSystemSettings";
import { dictationTopUpUrl, startCloudRecording, type CloudRecorder } from "./cloud-dictation";
import { GATEWAY_TOPUP_URL } from "../../shared/gateway-failure";
import { t } from "./i18n";

/**
 * 听写的两条路：本机系统识别（macOS）优先；没有系统识别但配了 MOSS 密钥时，走云端转写。
 * 两条路的结束方式不同——系统识别边录边出字，云端是「停下再整段转」。
 */
export function useComposerDictation({ draftId, text, onText, available, cloud = false, needsSetup = false }: {
  draftId: string;
  text: string;
  onText: (text: string) => void;
  available: boolean;
  cloud?: boolean;
  needsSetup?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [voicePhase, setVoicePhase] = useState<"idle" | "starting" | "listening" | "transcribing" | "done">("idle");
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [voiceHeard, setVoiceHeard] = useState(false);
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [speechError, setSpeechError] = useState<ReactNode>(null);
  // 转写失败若是梦币不足，这一条给出能点的出路（402 的 topup_url 由服务端放在响应体里）。
  const [speechAction, setSpeechAction] = useState<{ label: string; href: string } | null>(null);
  const draft = useRef({ id: draftId, text });
  draft.current = { id: draftId, text };
  const session = useRef({ draftId: "", base: "" });
  const cancel = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    cancel.current?.();
    setRecording(false);
  }, []);

  useEffect(() => {
    if (!recording) return;
    // The cloud path is owned by MediaRecorder in startCloud/stopWatch; never also start native Apple speech for it.
    if (cloud) return;
    const bridge = window.ogb;
    if (!bridge || session.current.draftId !== draftId) {
      setRecording(false);
      return;
    }
    setSpeechError(null);
    const base = session.current.base;
    let lastText = base;
    let active = true;
    const cancelSession = () => {
      if (!active) return;
      active = false;
      void bridge.speechStop();
      setRecording(false);
    };
    cancel.current = cancelSession;
    const offTranscript = bridge.onSpeechTranscript((line) => {
      if (!active || draft.current.id !== draftId) return;
      if (draft.current.text !== lastText) {
        cancelSession();
        return;
      }
      if (typeof line.text !== "string" || !line.text.trim()) return;
      lastText = base ? `${base}${/\s$/.test(base) ? "" : " "}${line.text}` : line.text;
      draft.current.text = lastText;
      onText(lastText);
    });
    const offEnd = bridge.onSpeechEnd(({ code, reason }) => {
      if (!active || draft.current.id !== draftId) return;
      active = false;
      setRecording(false);
      if (code === 2) {
        setSpeechError(t("composer.dictation.macOnly"));
      } else if (code === 1) {
        // A refused permission comes with a way to the pane that grants it.
        setSpeechError(reason === "speech-not-authorized" ? withOpenSettings(t("composer.dictation.permission"), "speech")
          : t(reason === "dictation-disabled" ? "composer.dictation.disabled" : "composer.dictation.failed"));
      }
    });
    void bridge.speechStart().catch(() => {
      if (!active) return;
      cancelSession();
      setSpeechError(t("composer.dictation.failed"));
    });
    return () => {
      if (cancel.current === cancelSession) cancel.current = null;
      offTranscript();
      offEnd();
      if (active) {
        active = false;
        void bridge.speechStop();
      }
    };
  }, [recording, draftId, onText, cloud]);

  const cloudSession = useRef<CloudRecorder | null>(null);
  const finishCloudRef = useRef<() => void>(() => {});
  const failureDetail = (error: unknown): string => {
    const message = error instanceof Error
      ? ((error as Error & { rawMessage?: string }).rawMessage ?? error.message)
      : "";
    if (/NotAllowedError|PermissionDenied|permission denied/i.test(message)) return t("composer.dictation.micDenied");
    if (message === "recording-unsupported") return t("composer.dictation.unsupported");
    if (/gateway is not answering|HTTP 50[234]|upstream_unavailable/i.test(message)) return t("composer.dictation.upstream");
    return message ? t("composer.dictation.failedDetail", { error: message }) : t("composer.dictation.failed");
  };

  const startCloud = useCallback(() => {
    setSpeechError(null); setSpeechAction(null); setVoiceLevel(0); setVoiceHeard(false); setVoiceElapsedMs(0); setVoicePhase("starting");
    void startCloudRecording(() => finishCloudRef.current(), (reading) => {
      setVoiceLevel(reading.level);
      setVoiceHeard(reading.heard);
      setVoiceElapsedMs(reading.elapsedMs);
    }).then((recorder) => {
      cloudSession.current = recorder;
      setSpeechError(null);
      setRecording(true);
      setVoicePhase("listening");
    }).catch((error: unknown) => {
      setVoicePhase("idle");
      const topUp = dictationTopUpUrl(error);
      if (topUp) {
        setSpeechError(t("composer.dictation.needCredit"));
        setSpeechAction({ label: t("composer.dictation.topUp"), href: topUp });
        return;
      }
      setSpeechError(failureDetail(error));
      setSpeechAction(null);
    });
  }, []);

  const finishCloud = useCallback(() => {
    const recorder = cloudSession.current;
    cloudSession.current = null;
    setRecording(false);
    setVoiceLevel(0);
    setVoiceElapsedMs(0);
    if (!recorder) { setVoicePhase("idle"); return; }
    setVoicePhase("transcribing");
    const base = session.current.base;
    void recorder.stop().then((spoken) => {
      if (!spoken) {
        setVoicePhase("idle");
        setSpeechError(t("composer.dictation.empty"));
        setSpeechAction(null);
        return;
      }
      // 转录只在停下来之后才有：接在进入听写时那段文字后面，不覆盖期间手动敲的内容。
      const prefix = draft.current.text !== base ? draft.current.text : base;
      const next = prefix ? `${prefix}${/\s$/.test(prefix) ? "" : " "}${spoken}` : spoken;
      draft.current.text = next;
      onText(next);
      setVoicePhase("done");
      if (doneTimer.current) clearTimeout(doneTimer.current);
      doneTimer.current = setTimeout(() => { setVoicePhase((phase) => phase === "done" ? "idle" : phase); doneTimer.current = null; }, 1_300);
    }).catch((error: unknown) => {
      setVoicePhase("idle");
      const body = (error as { body?: Record<string, unknown> } | null)?.body;
      const insufficient = body?.failure === "insufficient_balance" || body?.error === "insufficient_balance";
      if (insufficient) {
        setSpeechError(t("composer.dictation.needCredit"));
        setSpeechAction({ label: t("composer.dictation.topUp"), href: typeof body?.topup_url === "string" && body.topup_url ? body.topup_url : GATEWAY_TOPUP_URL });
        return;
      }
      setSpeechError(failureDetail(error));
      setSpeechAction(null);
    });
  }, [onText]);
  finishCloudRef.current = finishCloud;

  const toggle = () => {
    if (needsSetup) {
      setSpeechError(t("composer.dictation.setup"));
      setSpeechAction(null);
      return;
    }
    if (cloud) {
      if (recording) finishCloud();
      else if (voicePhase === "idle" || voicePhase === "done") {
        if (doneTimer.current) { clearTimeout(doneTimer.current); doneTimer.current = null; }
        session.current = { draftId, base: text };
        startCloud();
      }
      return;
    }
    if (!available || !window.ogb) {
      setSpeechError(t("composer.dictation.unavailable"));
    } else if (recording) {
      stop();
    } else {
      session.current = { draftId, base: text };
      setRecording(true);
    }
  };
  const stopAll = useCallback(() => {
    const recorder = cloudSession.current;
    cloudSession.current = null;
    recorder?.cancel();
    if (doneTimer.current) { clearTimeout(doneTimer.current); doneTimer.current = null; }
    setVoiceLevel(0); setVoiceHeard(false); setVoiceElapsedMs(0); setVoicePhase("idle");
    stop();
  }, [stop]);
  return { recording, voicePhase, voiceLevel, voiceHeard, voiceElapsedMs, speechError, speechAction, toggle, stop: stopAll };
}
