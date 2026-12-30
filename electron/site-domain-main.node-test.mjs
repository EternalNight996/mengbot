import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { DEFAULT_SITE_DOMAIN, configureUserDataDir, readSiteDomain, siteUrl, writeSiteDomain } from "./site-domain-main.mjs";

const dir = mkdtempSync(join(tmpdir(), "mengbot-site-domain-"));
configureUserDataDir(dir);
after(() => rmSync(dir, { recursive: true, force: true }));

describe("the main process mirror of the site domain", () => {
  it("starts on the domain that answers today", () => {
    assert.equal(DEFAULT_SITE_DOMAIN, "mengbot.com.cn");
    assert.equal(readSiteDomain(), "mengbot.com.cn");
    assert.equal(siteUrl("cloud"), "https://cloud.mengbot.com.cn");
    assert.equal(siteUrl("market", "/files/a.md"), "https://market.mengbot.com.cn/files/a.md");
  });

  it("keeps the renderer's choice, so the Cloud client follows it", () => {
    assert.equal(writeSiteDomain("mengbot.com.cn"), "mengbot.com.cn");
    assert.equal(readSiteDomain(), "mengbot.com.cn");
    assert.equal(siteUrl("cloud", "/account"), "https://cloud.mengbot.com.cn/account");
  });

  it("goes back to the shipped default for anything unusable", () => {
    assert.equal(writeSiteDomain("not a domain"), "mengbot.com.cn");
    assert.equal(readSiteDomain(), "mengbot.com.cn");
    assert.equal(writeSiteDomain("mengbot.com.cn"), "mengbot.com.cn");
    assert.equal(writeSiteDomain(null), "mengbot.com.cn");
    assert.equal(readSiteDomain(), "mengbot.com.cn");
  });

});
