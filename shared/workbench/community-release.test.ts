import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTrustedWorkbenchKeys, signWorkbenchRelease, verifyWorkbenchRelease } from "./release-signing.ts";
import { validateWorkbenchPackage } from "./contract.ts";

const vector = JSON.parse(readFileSync(new URL("./fixtures/workbench-community-vectors.json", import.meta.url), "utf8"));

describe("community workbench release vectors", () => {
  it("validates the signed fixture manifest as community v2 with author", () => {
    const checked = validateWorkbenchPackage(vector.manifest, vector.facts);
    expect(checked.ok).toBe(true);
    if (checked.ok) { expect(checked.value.formatVersion).toBe(2); expect(checked.value.source.kind).toBe("community"); expect(checked.value.author.name).toBe("张三"); }
  });
  it("reproduces the exact canonical envelope bytes and digest with the test-only key", () => {
    const signed = signWorkbenchRelease({ manifest: vector.manifest, facts: vector.facts, privateKey: vector.privateKeyPem, keyId: vector.keyId });
    expect(signed.rawSha256).toBe(vector.rawSha256);
    expect(Buffer.from(signed.bytes).toString("utf8")).toBe(vector.envelopeCanonical);
    expect(signed.digest).toBe(vector.digest);
  });
  it("verifies the fixture end to end and rejects tampered bytes or facts that do not support v2", () => {
    const parsed = parseTrustedWorkbenchKeys(JSON.stringify({ [vector.keyId]: vector.publicKeyPem }));
    if (!parsed.ok) throw new Error("fixture key invalid");
    const raw = Buffer.from(vector.envelopeCanonical, "utf8");
    expect(verifyWorkbenchRelease(raw, { keys: parsed.keys, facts: vector.facts })).toMatchObject({ ok: true, release: { manifest: { id: "my-cover-notes", formatVersion: 2 }, rawSha256: vector.rawSha256 } });
    const tampered = Buffer.from(vector.envelopeCanonical.replace("张三", "李四"));
    expect(verifyWorkbenchRelease(tampered, { keys: parsed.keys, facts: vector.facts }).ok).toBe(false);
    expect(() => signWorkbenchRelease({ manifest: vector.manifest, facts: { ...vector.facts, appVersion: "0.1.36", limits: vector.facts.limits }, privateKey: vector.privateKeyPem, keyId: vector.keyId })).not.toThrow();
    expect(() => signWorkbenchRelease({ manifest: { ...vector.manifest, host: ">=0.1.95 <1.0.0" }, facts: vector.facts, privateKey: vector.privateKeyPem, keyId: vector.keyId })).toThrow("not valid");
  });
});
