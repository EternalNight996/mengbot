// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { CLOUD_ACCOUNT_URL, CLOUD_BASE, cloudAccountUrl, cloudUrl, normalizeCloudBase, readCloudBase, writeCloudBase } from "@/lib/cloud-endpoints";
import { writeSiteDomain } from "@/lib/site-domain";

beforeEach(() => localStorage.clear());

describe("the Cloud address", () => {
  it("defaults to our hosted Cloud on the site domain that answers today", () => {
    expect(CLOUD_BASE).toBe("https://cloud.mengbot.com.cn");
    expect(CLOUD_ACCOUNT_URL, "account actions go to the unified account centre, not the Cloud host").toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(readCloudBase()).toBe(CLOUD_BASE);
    expect(cloudUrl()).toBe(CLOUD_BASE);
    expect(cloudUrl("/pro/buy")).toBe("https://cloud.mengbot.com.cn/pro/buy");
    expect(cloudAccountUrl()).toBe("https://apikey-admin.mengbot.com.cn/account");
  });

  it("moves with the site domain chosen in Experimental features, until the person saves an address", () => {
    writeSiteDomain("mengbot.com.cn");
    expect(readCloudBase()).toBe("https://cloud.mengbot.com.cn");
    expect(cloudAccountUrl(), "the account centre no longer follows the Cloud address").toBe("https://apikey-admin.mengbot.com.cn/account");
    writeCloudBase("https://cloud.example.com");
    writeSiteDomain("mengbot.com.cn");
    expect(readCloudBase(), "an explicit address is never overridden by the site domain").toBe("https://cloud.example.com");
    writeCloudBase(null);
    writeSiteDomain(null);
    expect(readCloudBase()).toBe(CLOUD_BASE);
  });

  it("keeps a person's own address, normalised, and goes back to the default when cleared", () => {
    writeCloudBase("  https://cloud.example.com/  ");
    expect(readCloudBase()).toBe("https://cloud.example.com");
    expect(cloudAccountUrl(), "a mirror Cloud still sends account actions to the configured account centre").toBe("https://apikey-admin.mengbot.com.cn/account");
    writeCloudBase(CLOUD_BASE);
    expect(readCloudBase()).toBe(CLOUD_BASE);
    expect(localStorage.getItem("mengbot.cloudBase")).toBeNull();
    writeCloudBase("https://cloud.example.com");
    writeCloudBase(null);
    expect(readCloudBase()).toBe(CLOUD_BASE);
  });

  it("ignores a stored value that is not a usable address", () => {
    localStorage.setItem("mengbot.cloudBase", "not a url");
    expect(readCloudBase()).toBe(CLOUD_BASE);
  });

  it("refuses addresses that would leak a password or carry a query", () => {
    for (const bad of [
      "",
      "cloud.example.com",
      "ftp://cloud.example.com",
      "https://user:pass@cloud.example.com",
      "https://cloud.example.com/?a=1",
      "https://cloud.example.com/#x",
    ]) {
      expect(normalizeCloudBase(bad), bad).toBeNull();
    }
    expect(normalizeCloudBase("http://localhost:8080")).toBe("http://localhost:8080");
  });
});
