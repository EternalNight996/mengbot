import { describe, expect, it } from "vitest";
import { errorLine } from "./detail.ts";

describe("工具报错的那一行", () => {
  it("普通文本取第一行", () => {
    expect(errorLine("ENOENT: no such file\nmore")).toBe("ENOENT: no such file");
  });

  it("JSON 形态的报错里挖出消息，而不是留一个「[」", () => {
    expect(errorLine('[{"message":"read failed: permission denied","code":"EACCES"}]')).toBe("read failed: permission denied");
    expect(errorLine('{"error":{"message":"boom"}}')).toBe("boom");
  });

  it("解析不出来的 JSON 就跳到第一句像话的文字", () => {
    expect(errorLine("[\n  {\n  broken")).toBe("broken");
  });

  it("空输出没有错误行", () => {
    expect(errorLine("")).toBeUndefined();
    expect(errorLine("   \n  ")).toBeUndefined();
  });
});
