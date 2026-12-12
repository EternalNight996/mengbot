// Reading through LingDT-Decision on System One (POST <gateway>/v1/systemone): a text field is an `extract` question
// answered with source-text spans, a boolean is a `noul` question and an enum a `choice` question. Only
// lingdt-decision-1.0 extracts — the 1.1 models refuse that type — so extraction asks 1.0 whatever the decider names.
// Spans carry start/end offsets this route has been seen to misreport, so only the span text is read.
import { refusal } from "../decider/jev.ts";
import { systemoneEndpoint } from "../decider/openrouter.ts";
import type { ExtractBackendRequest, ExtractBackendResult, ExtractedValues, FieldSchema, FieldSpec, FieldValue } from "./types.ts";

export const SYSTEMONE_EXTRACT_MODEL = "lingdt-decision-1.0";
/** A field's answer is one span; a few are read when the model offers alternatives. */
const SPANS_READ = 8;
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const SLASH_DATE = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/;
const MONTHS: readonly string[] = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?$/i;
const DAY_MONTH_YEAR = /^(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*(\d{4}))?$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const instructionsFor = (name: string, spec: FieldSpec): string =>
  spec.description?.trim() || `The ${name.replace(/_/g, " ")} the text states, if any.`;

/** One question per field, of the type that answers it best: spans for text, noul for yes/no, choice for enum. */
export function systemoneExtractBody(fields: FieldSchema, text: string, model: string) {
  const questions: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(fields)) {
    const instructions = instructionsFor(name, spec);
    if (spec.type === "boolean") {
      questions[name] = { type: "noul", instructions, criteria: { false: "No", true: "Yes" } };
    } else if (spec.type === "enum") {
      const criteria = Object.fromEntries((spec.options ?? []).map((option) => [option, option]));
      questions[name] = { type: "choice", instructions, criteria };
    } else {
      questions[name] = { type: "extract", instructions, criteria: { [name]: instructions }, context: text };
    }
  }
  return { model, state: { text }, questions };
}

function spanTexts(answer: unknown): { text: string; confidence: number }[] {
  if (!isRecord(answer) || !Array.isArray(answer.spans)) return [];
  const spans: { text: string; confidence: number }[] = [];
  for (const span of answer.spans.slice(0, SPANS_READ)) {
    if (!isRecord(span) || typeof span.text !== "string") continue;
    const text = span.text.trim();
    if (!text) continue;
    const confidence = typeof span.confidence === "number" && Number.isFinite(span.confidence) ? span.confidence : 0;
    spans.push({ text, confidence });
  }
  // The model may offer several spans; the one it is surest of is the answer.
  return spans.sort((a, b) => b.confidence - a.confidence);
}

const DIGITS = /\d[\d,]*(?:\.\d+)?/;

/** An amount as the text writes it: "CNY 1,299" is 1299, and a span with no number at all is null. */
export function numberFrom(text: string): number | null {
  const found = DIGITS.exec(text);
  if (!found) return null;
  const value = Number(found[0].replace(/,/g, ""));
  return Number.isFinite(value) ? value : null;
}

const padded = (value: number): string => String(value).padStart(2, "0");
const iso = (year: number, month: number, day: number): string | null => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const stamp = `${year}-${padded(month)}-${padded(day)}`;
  return Number.isNaN(Date.parse(`${stamp}T00:00:00Z`)) ? null : stamp;
};

/** A date the text writes, as YYYY-MM-DD: an ISO one, a 12/1 style one, or a month name. A year the text omits is the
 * reference year, so "1 December" inside a December email lands on this year's date. */
export function dateFrom(text: string, referenceDate: string): string | null {
  const year = Number(referenceDate.slice(0, 4)) || new Date().getUTCFullYear();
  const trimmed = text.trim();
  const exact = ISO_DATE.exec(trimmed);
  if (exact) return iso(Number(exact[1]), Number(exact[2]), Number(exact[3]));
  const slashed = SLASH_DATE.exec(trimmed);
  if (slashed) {
    const first = Number(slashed[1]);
    const second = Number(slashed[2]);
    const said = slashed[3] ? Number(slashed[3].length === 2 ? `20${slashed[3]}` : slashed[3]) : year;
    // The month is the side that can be a month: 12/1 is December 1st, 25/12 is the 25th of December.
    return first <= 12 ? iso(said, first, second) : iso(said, second, first);
  }
  const named = MONTH_NAMES.exec(trimmed);
  if (named) {
    const month = MONTHS.indexOf(named[1]!.toLowerCase()) + 1;
    return iso(named[3] ? Number(named[3]) : year, month, Number(named[2]));
  }
  // "1 Dec 2027" is the same date as "December 1, 2027", and `Date.parse` would read it in the host's own zone.
  const reversed = DAY_MONTH_YEAR.exec(trimmed);
  if (reversed) {
    const month = MONTHS.indexOf(reversed[2]!.toLowerCase());
    return month < 0 ? null : iso(reversed[3] ? Number(reversed[3]) : year, month + 1, Number(reversed[1]));
  }
  return null;
}

function textValue(spec: FieldSpec, spans: { text: string }[], referenceDate: string): FieldValue {
  for (const span of spans) {
    if (spec.type === "number") {
      const number = numberFrom(span.text);
      if (number !== null) return number;
    } else if (spec.type === "date") {
      const date = dateFrom(span.text, referenceDate);
      if (date) return date;
    } else {
      return span.text;
    }
  }
  return null;
}

function valueOf(spec: FieldSpec, answer: unknown, referenceDate: string): FieldValue {
  if (!isRecord(answer)) return null;
  if (spec.type === "boolean") return typeof answer.noul === "number" && Number.isFinite(answer.noul) ? answer.noul > 0.5 : null;
  if (spec.type === "enum") {
    const choice = answer.choice;
    return typeof choice === "string" && spec.options?.includes(choice) ? choice : null;
  }
  return textValue(spec, spanTexts(answer), referenceDate);
}

/** The route's answer: { values, model }. A field the model left out is null, never a guess. */
export function parseSystemoneExtract(body: unknown, fields: FieldSchema, referenceDate: string): { values: ExtractedValues; model?: string } | null {
  if (!isRecord(body) || body.errorCode !== 0 || !isRecord(body.answers)) return null;
  const values: ExtractedValues = {};
  for (const [name, spec] of Object.entries(fields)) {
    values[name] = valueOf(spec, body.answers[name], referenceDate);
  }
  const model = typeof body.model === "string" && body.model.length <= 80 ? body.model : undefined;
  return { values, ...(model ? { model } : {}) };
}

export async function extractWithSystemone(request: ExtractBackendRequest): Promise<ExtractBackendResult> {
  const text = request.input.text;
  // Spans are source text, so there is nothing to read in an image.
  if (typeof text !== "string" || !text.trim() || request.input.images?.length) return { ok: false, reason: "misconfigured" };
  const endpoint = systemoneEndpoint(request.baseUrl, SYSTEMONE_EXTRACT_MODEL);
  if (!endpoint) return { ok: false, reason: "misconfigured" };
  let response: Response;
  try {
    response = await request.fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${request.key}`,
        "content-type": "application/json",
        accept: "application/json",
        "x-request-id": `mengbot-${Date.now()}`,
      },
      body: JSON.stringify(systemoneExtractBody(request.fields, text, SYSTEMONE_EXTRACT_MODEL)),
      signal: request.signal,
      // Never replay the key to wherever a redirect points.
      redirect: "error",
    });
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return refusal(response.status) as ExtractBackendResult;
  }
  try {
    const parsed = parseSystemoneExtract(await response.json(), request.fields, request.referenceDate);
    return parsed ? { ok: true, ...parsed } : { ok: false, reason: "malformed" };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}
