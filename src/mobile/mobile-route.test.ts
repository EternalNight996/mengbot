import { describe, expect, it } from "vitest";
import { phoneChatSearch, phoneListSearch, phoneMentionConsumedSearch, phoneMentionSearch, readPhoneChat, readPhoneMention } from "./mobile-route";

describe("phone route", () => {
  it("没有参数时是列表页", () => {
    expect(readPhoneChat("")).toBeNull();
    expect(readPhoneChat("?foo=1")).toBeNull();
    expect(readPhoneChat("?chat=")).toBeNull();
    expect(readPhoneChat("?chat=%20")).toBeNull();
  });

  it("读出会话 id", () => {
    expect(readPhoneChat("?chat=abc-123")).toBe("abc-123");
    expect(readPhoneChat("?foo=1&chat=abc")).toBe("abc");
  });

  it("进会话时保留其它参数", () => {
    expect(phoneChatSearch("", "id1")).toBe("?chat=id1");
    expect(phoneChatSearch("?foo=1", "id1")).toBe("?foo=1&chat=id1");
    expect(phoneChatSearch("?chat=old&foo=1", "new")).toBe("?chat=new&foo=1");
  });

  it("深链定位：带 mention 进会话，消费后摘掉", () => {
    expect(readPhoneMention("?chat=c1&mention=m9")).toBe("m9");
    expect(readPhoneMention("?chat=c1")).toBeNull();
    expect(phoneMentionSearch("?foo=1", "c1", "m9")).toBe("?foo=1&chat=c1&mention=m9");
    expect(phoneMentionConsumedSearch("?chat=c1&mention=m9")).toBe("?chat=c1");
  });

  it("回列表时只摘掉 chat", () => {
    expect(phoneListSearch("?chat=id1")).toBe("");
    expect(phoneListSearch("?chat=id1&foo=1")).toBe("?foo=1");
    expect(phoneListSearch("?foo=1")).toBe("?foo=1");
  });
});
