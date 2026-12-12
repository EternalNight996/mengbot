import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { withOpenSettings } from "@/components/OpenSystemSettings";
import { dictationTopUpUrl, startCloudRecording, type CloudRecorder } from "./cloud-dictation";
import { GATEWAY_TOPUP_URL } from "../../shared/gateway-failure";
import { t } from "./i18n";

/**
 * 听写的两条路：本机系统识别（macOS）优先；没有系统识别但配了 MOSS 密钥时，走云端转写。
 * 两条路的结束方式不同——系统识别边录边出字，云端是「停下再整段转」。
 */
export function useComposerDictation({ draftId, text, onText, available, cloud = false }: {
  draftId: string;
  text: string;
  onText: (text: string) => void;
  available: boolean;
  cloud?: boolean;
}) {
  const [recording, setRecording] = useState(false);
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
  }, [recording, draftId, onText]);

  const cloudSession = useRef<CloudRecorder | null>(null);

  const startCloud = useCallback(() => {
    void startCloudRecording().then((recorder) => {
      cloudSession.current = recorder;
      setSpeechError(null);
      setRecording(true);
    }).catch((error: unknown) => {
      const topUp = dictationTopUpUrl(error);
      if (topUp) {
        setSpeechError(t("composer.dictation.needCredit"));
        setSpeechAction({ label: t("composer.dictation.topUp"), href: topUp });
        return;
      }
      setSpeechError(t("composer.dictation.failed"));
      setSpeechAction(null);
    });
  }, []);

  const finishCloud = useCallback(() => {
    const recorder = cloudSession.current;
    cloudSession.current = null;
    setRecording(false);
    if (!recorder) return;
    const base = session.current.base;
    void recorder.stop().then((spoken) => {
      if (!spoken) return;
      // 转录只在停下来之后才有：接在进入听写时那段文字后面，不覆盖期间手动敲的内容。
      const prefix = draft.current.text !== base ? draft.current.text : base;
      const next = prefix ? `${prefix}${/\s$/.test(prefix) ? "" : " "}${spoken}` : spoken;
      draft.current.text = next;
      onText(next);
    }).catch((error: unknown) => {
      const body = (error as { body?: Record<string, unknown> } | null)?.body;
      const insufficient = body?.failure === "insufficient_balance" || body?.error === "insufficient_balance";
      if (insufficient) {
        setSpeechError(t("composer.dictation.needCredit"));
        setSpeechAction({ label: t("composer.dictation.topUp"), href: typeof body?.topup_url === "string" && body.topup_url ? body.topup_url : GATEWAY_TOPUP_URL });
        return;
      }
      setSpeechError(t("composer.dictation.failed"));
      setSpeechAction(null);
    });
  }, [onText]);

  const toggle = () => {
    if (cloud && !available) {
      if (recording) finishCloud();
      else {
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
    stop();
  }, [stop]);
  return { recording, speechError, speechAction, toggle, stop: stopAll };
}
