// Reading through LingDT-Decision: a text field is an extract question answered with source spans, a boolean a noul
// question, an enum a choice question — and only lingdt-decision-1.0 extracts. No live calls.
import { describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import { createExtractor } from "./index.ts";
import { dateFrom, numberFrom, parseSystemoneExtract, systemoneExtractBody } from "./systemone.ts";
import type { FieldSchema } from "./types.ts";

const KEY = "sk-unit-lingdt-0123456789";
const SYSTEMONE = "https://maas-api.antdigital.com/v1/systemone";
const FIELDS: FieldSchema = {
  sender: { type: "string", description: "Who sent it." },
  amount: { type: "number" },
  deadline: { type: "date" },
  needs_reply: { type: "boolean" },
  kind: { type: "enum", options: ["work", "receipt", "other"] },
};
const TEXT = "Hi, this is Alice. The invoice is CNY 1,299 and due on 2026-12-01. Please reply.";

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const extractor = (config: AppConfig, fetchImpl: FetchMock) =>
  createExtractor({ config: () => config, fetch: fetchImpl as unknown as typeof fetch, timeZone: () => "UTC" });
const sent = (fetchImpl: FetchMock, index = 0) => {
  const [url, init] = fetchImpl.mock.calls[index]!;
  const headers = init!.headers as Record<string, string>;
  return { url: String(url), auth: headers.authorization, body: JSON.parse(String(init!.body)) };
};
const LINGDT: AppConfig = {
  decider: { enabled: true, provider: "openrouter", openrouterKey: KEY, openrouterModel: "lingdt-decision-1.1-27b", openrouterBaseUrl: SYSTEMONE, openrouterApi: "chat" },
};
const span = (type: string, text: string, confidence = 0.9) => ({ type, text, start: 0, end: text.length, probabilities: { [type]: 1 }, confidence });
/** A live-shaped answer: one extract question explains itself with two spans, the surest second. */
const answered = (answers: Record<string, unknown>) => json({ model: "lingdt-decision-1.0", answers, usage: { input_tokens: 96, output_tokens: 0 }, errorCode: 0 });

describe("the request LingDT-Decision reads", () => {
  it("asks a text field with an extract question, a boolean with noul and an enum with choice", () => {
    const body = systemoneExtractBody(FIELDS, TEXT, "lingdt-decision-1.0");
    expect(body.model).toBe("lingdt-decision-1.0");
    expect(body.state).toEqual({ text: TEXT });
    expect(body.questions.sender).toEqual({ type: "extract", instructions: "Who sent it.", criteria: { sender: "Who sent it." }, context: TEXT });
    expect(body.questions.amount).toMatchObject({ type: "extract", instructions: "The amount the text states, if any.", context: TEXT });
    expect(body.questions.needs_reply).toEqual({ type: "noul", instructions: "The needs reply the text states, if any.", criteria: { false: "No", true: "Yes" } });
    expect(body.questions.kind).toMatchObject({ type: "choice", criteria: { work: "work", receipt: "receipt", other: "other" } });
    // The route takes 1–32 questions, and one field is one question.
    expect(Object.keys(body.questions)).toHaveLength(5);
  });

  it("reads an amount out of the span's own words, and a date in either spelling", () => {
    expect(numberFrom("CNY 1,299")).toBe(1299);
    expect(numberFrom("INV-77")).toBe(77);
    expect(numberFrom("no number here")).toBeNull();
    expect(dateFrom("2026-12-01", "2026-11-16")).toBe("2026-12-01");
    expect(dateFrom("12/1/2026", "2026-11-16")).toBe("2026-12-01");
    expect(dateFrom("25/12", "2026-11-16")).toBe("2026-12-25");
    expect(dateFrom("December 1", "2026-11-16")).toBe("2026-12-01");
    expect(dateFrom("1 Dec 2027", "2026-11-16")).toBe("2027-12-01");
    expect(dateFrom("2026-13-01", "2026-11-16")).toBeNull();
    expect(dateFrom("soon-ish", "2026-11-16")).toBeNull();
  });
});

describe("the answer LingDT-Decision gives", () => {
  const answer = {
    sender: { type: "extract", spans: [span("sender", "Alice", 0.62), span("sender", "Bob", 0.84)], model_span_count: 2, truncated: false },
    amount: { type: "extract", spans: [span("amount", "INV-77", 0.91), span("amount", "CNY 1,299", 0.94)], model_span_count: 2, truncated: false },
    deadline: { type: "extract", spans: [span("deadline", "2026-12-01", 0.97)], model_span_count: 1, truncated: false },
    needs_reply: { type: "noul", noul: 0.9371 },
    kind: { type: "choice", choice: "other", probabilities: { work: 0.3, receipt: 0.0031, other: 0.6969 }, confidence: 0.5959 },
  };

  it("turns spans, a probability and a choice into typed values, surest span first", () => {
    expect(parseSystemoneExtract({ errorCode: 0, model: "lingdt-decision-1.0", answers: answer }, FIELDS, "2026-11-16")).toEqual({
      model: "lingdt-decision-1.0",
      values: { sender: "Bob", amount: 1299, deadline: "2026-12-01", needs_reply: true, kind: "other" },
    });
  });

  it("a field with no answer is null, a nonzero errorCode is not an answer", () => {
    const partial = parseSystemoneExtract({ errorCode: 0, answers: { sender: answer.sender } }, FIELDS, "2026-11-16");
    expect(partial?.values).toEqual({ sender: "Bob", amount: null, deadline: null, needs_reply: null, kind: null });
    expect(parseSystemoneExtract({ errorCode: 10012, answers: answer }, FIELDS, "2026-11-16")).toBeNull();
    expect(parseSystemoneExtract({ answers: answer }, FIELDS, "2026-11-16")).toBeNull();
    expect(parseSystemoneExtract("nope", FIELDS, "2026-11-16")).toBeNull();
  });

  it("a choice outside the options, and a probability that is not a number, are nulls", () => {
    const odd = parseSystemoneExtract({ errorCode: 0, answers: { kind: { type: "choice", choice: "ghost" }, needs_reply: { type: "noul", noul: "0.9" } } }, { kind: FIELDS.kind, needs_reply: FIELDS.needs_reply }, "2026-11-16");
    expect(odd?.values).toEqual({ kind: null, needs_reply: null });
  });
});

describe("extraction through the decider's System One address", () => {
  it("POSTs the route root with the extracting model, whatever the decider names", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answered({
      sender: { type: "extract", spans: [span("sender", "Alice")] },
      amount: { type: "extract", spans: [span("amount", "CNY 1,299")] },
      deadline: { type: "extract", spans: [span("deadline", "2026-12-01")] },
      needs_reply: { type: "noul", noul: 0.9 },
      kind: { type: "choice", choice: "receipt" },
    }));
    const result = await extractor(LINGDT, fetchImpl).extract("botExtract", FIELDS, { text: TEXT });
    expect(result).toMatchObject({
      ok: true, provider: "openrouter", model: "lingdt-decision-1.0",
      values: { sender: "Alice", amount: 1299, deadline: "2026-12-01", needs_reply: true, kind: "receipt" },
    });
    const call = sent(fetchImpl);
    expect(call.url).toBe(SYSTEMONE);
    expect(call.auth).toBe(`Bearer ${KEY}`);
    expect(call.body.model).toBe("lingdt-decision-1.0");
    expect(call.body.questions.sender.context).toBe(TEXT);
  });

  it("an address that spells the model after /systemone still POSTs the root", async () => {
    const fetchImpl: FetchMock = vi.fn<typeof fetch>().mockResolvedValue(answered({ sender: { type: "extract", spans: [span("sender", "Alice")] } }));
    const config: AppConfig = { decider: { ...LINGDT.decider, openrouterBaseUrl: `${SYSTEMONE}/lingdt-decision-1.1-27b` } };
    await extractor(config, fetchImpl).extract("botExtract", { sender: FIELDS.sender }, { text: TEXT });
    expect(sent(fetchImpl).url).toBe(SYSTEMONE);
  });

  it("a refusal keeps its status, and a body that is not an answer is malformed", async () => {
    const refused = vi.fn<typeof fetch>().mockResolvedValue(new Response("Method Not Allowed", { status: 405 }));
    await expect(extractor(LINGDT, refused).extract("botExtract", FIELDS, { text: TEXT }))
      .resolves.toMatchObject({ ok: false, provider: "openrouter", reason: "http_error", status: 405 });
    const broken = vi.fn<typeof fetch>().mockResolvedValue(json({ errorCode: 10012 }));
    await expect(extractor(LINGDT, broken).extract("botExtract", FIELDS, { text: TEXT }))
      .resolves.toMatchObject({ ok: false, reason: "malformed" });
  });

  it("an image is not something this route reads", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const result = await extractor(LINGDT, fetchImpl).extract("botExtract", FIELDS, { images: [{ mime: "image/png", data: "AAAA" }] });
    expect(result).toMatchObject({ ok: false, reason: "misconfigured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
