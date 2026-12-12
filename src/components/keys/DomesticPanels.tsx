import { useState } from "react";
import { ExternalLink, Eye, EyeOff, Loader2 } from "lucide-react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import { cloudAccountUrl, normalizeCloudBase, readCloudBase, writeCloudBase } from "@/lib/cloud-endpoints";
import { normalizeImageGenerationUrl } from "../../../shared/image-generation";
import { KEY_FIELD } from "./KeyRow";
import { errorText } from "./key-save";
import type { ImagePreset } from "./domestic-presets";

/** Validates the custom picture connection and saves it; the caller decides where the key itself goes. */
async function saveImageConnection(url: string, model: string): Promise<{ status: ConfigStatus; url: string }> {
  let normalized: string;
  try {
    normalized = normalizeImageGenerationUrl(url);
  } catch {
    throw new Error(t("keys.domestic.badAddress"));
  }
  const trimmed = model.trim();
  if (!trimmed || trimmed.length > 200 || /[\r\n\0]/.test(trimmed)) throw new Error(t("keys.domestic.imageNeedsModel"));
  const status = await api<ConfigStatus>("/api/config", {
    method: "PUT",
    body: JSON.stringify({ imageGen: { provider: "custom", customUrl: normalized, customModel: trimmed } }),
  });
  return { status, url: normalized };
}

/** The Cloud address row: our address by default, editable, and one button that opens whatever is filled in.
 * Both MengBot rows on the keys page (Computers and Apps and tools) show this one value. */
export function CloudAddressPanel({ protocol = false }: { protocol?: boolean }) {
  const [value, setValue] = useState(() => readCloudBase());
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const text = value.trim();
    if (!text) {
      writeCloudBase(null);
      // Back to whatever the Cloud address is now: the site domain in Experimental features, unless another one is saved.
      setValue(readCloudBase());
      setError(null);
      return;
    }
    const next = normalizeCloudBase(text);
    if (!next) {
      setError(t("keys.mengbotCloud.invalid"));
      return;
    }
    writeCloudBase(next);
    setValue(next);
    setError(null);
  };

  return (
    <div data-cloud-row={protocol ? "protocol" : "cloud"} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          data-cloud-address
          type="url"
          value={value}
          onChange={(event) => { setError(null); setValue(event.target.value); }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            save();
          }}
          placeholder={readCloudBase()}
          aria-label={t("keys.mengbotCloud.address")}
          autoComplete="off"
          spellCheck={false}
          className={cn(KEY_FIELD, "min-w-[min(100%,14rem)] flex-1")}
        />
        {/* The Cloud's root serves the web shell, which has no server to talk to and waits forever;
            the account page is the one address that does something for someone who is not signed in. */}
        <button type="button" data-cloud-open className="ui-button shrink-0" onClick={() => void openExternalLink(cloudAccountUrl())}>
          {t("keys.row.open")}
        </button>
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.mengbotCloud.hint", { url: readCloudBase() })}</p>
      {protocol && <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.mengbotProtocol.note")}</p>}
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

const hostOf = (url?: string): string => {
  try { return url ? new URL(url).hostname.toLowerCase() : ""; } catch { return ""; }
};

/** One China-hosted picture preset: its own address and model, saved as the custom picture provider, plus a key.
 * The connection is one slot shared by every preset, so a saved address belongs to the preset whose host it is:
 * that is what the fields show on reopening, and what "in use" means. */
export function ImagePresetPanel({ preset }: { preset: ImagePreset }) {
  const { state, dispatch } = useStore();
  const imageGen = state.config?.imageGen;
  const savedConnection = imageGen?.provider === "custom" && imageGen.customUrl && imageGen.customModel
    && hostOf(imageGen.customUrl) === hostOf(preset.baseUrl)
    ? { url: imageGen.customUrl, model: imageGen.customModel }
    : null;
  const inUse = savedConnection !== null && imageGen?.configured === true;
  // Null until the person edits: the field then follows the saved connection, or the preset's own defaults.
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState<string | null>(null);
  const url = urlDraft ?? savedConnection?.url ?? preset.baseUrl;
  const model = modelDraft ?? savedConnection?.model ?? preset.model;
  const [key, setKey] = useState("");
  // A pasted key is easier to check than to retype, and a picture key is easy to paste wrong: it shows as typed.
  const [reveal, setReveal] = useState(true);
  // The vendor's own model list, asked with the key this machine saved.
  const [models, setModels] = useState<string[]>([]);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const applied = (config: ConfigStatus) => dispatch({ type: "configStatus", config });

  const listModels = async () => {
    if (listing) return;
    setListing(true);
    setModelNote(null);
    try {
      const answer = await api<{ models: string[]; error?: string }>("/api/image/models", {
        method: "POST",
        body: JSON.stringify({ baseUrl: url }),
      });
      setModels(answer.models);
      setModelNote(answer.error ?? t("keys.domestic.imageModelsCount", { count: String(answer.models.length) }));
      // Nothing typed yet: offer the first model the vendor listed.
      if (!model && answer.models[0]) {
        setModelDraft(answer.models[0]);
        setSaved(false);
      }
    } catch (cause) {
      setModelNote(errorText(cause));
    } finally {
      setListing(false);
    }
  };

  const save = async () => {
    if (busy) return;
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const typed = key.trim();
      if (typed) {
        applied(window.ogb?.setCredential
          ? await window.ogb.setCredential("customImageApiKey", typed)
          : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: { customApiKey: typed } }) }));
        setKey("");
      }
      const stored = await saveImageConnection(url, model);
      applied(stored.status);
      // Back to following what is stored, which is now this connection.
      setUrlDraft(null);
      setModelDraft(null);
      setSaved(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-image-preset={preset.id} className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("keys.domestic.imageAddress")}
          <input
            data-image-url
            type="url"
            value={url}
            onChange={(event) => { setError(null); setSaved(false); setUrlDraft(event.target.value); }}
            placeholder={preset.baseUrl}
            autoComplete="off"
            spellCheck={false}
            className={KEY_FIELD}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("keys.domestic.imageModel")}
          <input
            data-image-model
            type="text"
            value={model}
            onChange={(event) => { setError(null); setSaved(false); setModelDraft(event.target.value); }}
            placeholder={preset.model}
            autoComplete="off"
            spellCheck={false}
            list="image-model-options"
            className={KEY_FIELD}
          />
          <datalist id="image-model-options">
            {models.map((id) => <option key={id} value={id} />)}
          </datalist>
          <button
            type="button"
            data-image-models
            disabled={listing || busy}
            onClick={() => void listModels()}
            className="mt-1 self-start text-[12px] font-medium text-accent-text hover:underline disabled:opacity-50"
          >
            {listing ? t("keys.testing") : t("keys.domestic.imageFetchModels")}
          </button>
          {modelNote && <span role="status" className="text-[12px] leading-4 text-ink-secondary">{modelNote}</span>}
        </label>
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.domestic.imageAddressHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          data-image-key
          type={reveal ? "text" : "password"}
          value={key}
          onChange={(event) => { setError(null); setSaved(false); setKey(event.target.value); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            void save();
          }}
          disabled={busy}
          placeholder={t("keys.domestic.imageKey")}
          aria-label={t("keys.domestic.imageKey")}
          autoComplete="off"
          spellCheck={false}
          className={cn(KEY_FIELD, "min-w-[min(100%,12rem)] flex-1")}
        />
        <button
          type="button"
          data-image-reveal
          aria-pressed={reveal}
          aria-label={t(reveal ? "keys.key.hide" : "keys.key.show")}
          title={t(reveal ? "keys.key.hide" : "keys.key.show")}
          disabled={busy || !key}
          onClick={() => setReveal((current) => !current)}
          className="ui-button shrink-0 disabled:opacity-40"
        >
          {reveal ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
        </button>
        <button type="button" data-image-save className="ui-button ui-button-primary shrink-0" disabled={busy} onClick={() => void save()}>
          {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
          {t("keys.domestic.imageSave")}
        </button>
        <a href={preset.keyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-accent-text hover:underline">
          {t("keys.row.getKey")}
          <ExternalLink size={11} aria-hidden="true" />
        </a>
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.domestic.imageOptionalKey")}</p>
      {inUse && <p role="status" className="text-[12px] leading-4 text-success">{t("keys.domestic.imageInUse")}</p>}
      {saved && <p role="status" className="text-[12px] leading-4 text-success">{t("keys.domestic.imageSaved")}</p>}
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

/** The Custom picture row's connection: address and model, saved as the custom picture provider.
 * Its key is the row's own key field above, so this never touches a credential. */
export function CustomImagePanel() {
  const { state, dispatch } = useStore();
  const imageGen = state.config?.imageGen;
  const [url, setUrl] = useState(imageGen?.customUrl ?? "");
  const [model, setModel] = useState(imageGen?.customModel ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // The vendor's own model list, asked with the address typed above: the same call the presets use.
  const [models, setModels] = useState<string[]>([]);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  // This screen is where a custom picture key is typed now, and a pasted key is easier to check than to retype.
  const [key, setKey] = useState("");
  const [reveal, setReveal] = useState(true);

  const listModels = async () => {
    if (listing) return;
    setListing(true);
    setModelNote(null);
    try {
      const answer = await api<{ models: string[]; error?: string }>("/api/image/models", {
        method: "POST",
        body: JSON.stringify({ baseUrl: url }),
      });
      setModels(answer.models);
      setModelNote(answer.error ?? t("keys.domestic.imageModelsCount", { count: String(answer.models.length) }));
      if (!model && answer.models[0]) {
        setModel(answer.models[0]);
        setSaved(false);
      }
    } catch (cause) {
      setModelNote(errorText(cause));
    } finally {
      setListing(false);
    }
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const typed = key.trim();
      if (typed) {
        dispatch({ type: "configStatus", config: window.ogb?.setCredential
          ? await window.ogb.setCredential("customImageApiKey", typed)
          : await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: { customApiKey: typed } }) }) });
        setKey("");
      }
      const stored = await saveImageConnection(url, model);
      dispatch({ type: "configStatus", config: stored.status });
      setUrl(stored.url);
      setSaved(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-image-custom className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("keys.domestic.imageAddress")}
          <input
            data-image-custom-url
            type="url"
            value={url}
            onChange={(event) => { setError(null); setSaved(false); setUrl(event.target.value); }}
            placeholder="https://api.example.com/v1"
            autoComplete="off"
            spellCheck={false}
            className={KEY_FIELD}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("keys.domestic.imageModel")}
          <input
            data-image-custom-model
            type="text"
            value={model}
            onChange={(event) => { setError(null); setSaved(false); setModel(event.target.value); }}
            placeholder="vendor/model"
            autoComplete="off"
            spellCheck={false}
            list="image-custom-model-options"
            className={KEY_FIELD}
          />
          <datalist id="image-custom-model-options">
            {models.map((id) => <option key={id} value={id} />)}
          </datalist>
          <button
            type="button"
            data-image-custom-models
            disabled={listing || busy}
            onClick={() => void listModels()}
            className="mt-1 self-start text-[12px] font-medium text-accent-text hover:underline disabled:opacity-50"
          >
            {listing ? t("keys.testing") : t("keys.domestic.imageFetchModels")}
          </button>
          {modelNote && <span role="status" className="text-[12px] leading-4 text-ink-secondary">{modelNote}</span>}
        </label>
      </div>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("keys.domestic.imageAddressHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          data-image-custom-key
          type={reveal ? "text" : "password"}
          value={key}
          onChange={(event) => { setError(null); setSaved(false); setKey(event.target.value); }}
          disabled={busy}
          placeholder={t("keys.domestic.imageKey")}
          aria-label={t("keys.domestic.imageKey")}
          autoComplete="off"
          spellCheck={false}
          className={cn(KEY_FIELD, "min-w-[min(100%,12rem)] flex-1")}
        />
        <button
          type="button"
          data-image-custom-reveal
          aria-pressed={reveal}
          aria-label={t(reveal ? "keys.key.hide" : "keys.key.show")}
          title={t(reveal ? "keys.key.hide" : "keys.key.show")}
          disabled={busy || !key}
          onClick={() => setReveal((current) => !current)}
          className="ui-button shrink-0 disabled:opacity-40"
        >
          {reveal ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
        </button>
        <button type="button" data-image-custom-save className="ui-button ui-button-primary shrink-0" disabled={busy} onClick={() => void save()}>
          {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
          {t("keys.domestic.imageSave")}
        </button>
        <span className="text-[12px] leading-4 text-ink-secondary">{t("keys.domestic.imageOptionalKey")}</span>
      </div>
      {saved && <p role="status" className="text-[12px] leading-4 text-success">{t("keys.domestic.imageSaved")}</p>}
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}
