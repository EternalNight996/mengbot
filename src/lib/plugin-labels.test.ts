import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { pluginDisplayName } from "./plugin-labels";

describe("pluginDisplayName", () => {
  it("maps the official jianying connector to its friendly localized name and leaves unknown ids raw", () => {
    expect(pluginDisplayName("jianying")).toBe(t("videoAssembly.app.jianying.name"));
    expect(pluginDisplayName("JianYing")).toBe(t("videoAssembly.app.jianying.name"));
    expect(pluginDisplayName("novel")).toBeUndefined();
    expect(pluginDisplayName("")).toBeUndefined();
  });
});
