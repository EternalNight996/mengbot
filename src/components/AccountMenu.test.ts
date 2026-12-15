import { afterEach, expect, it, vi } from "vitest";
import { accountMenuItems, cloudRowLabel, cloudSignIn, switchNote } from "./AccountMenu";

afterEach(() => vi.clearAllMocks());
const actions = { signOut: vi.fn(), add: vi.fn() };
const a = { id: "a", email: "a@example.test" };

it("the You menu: just the address and Sign out, with no list of accounts", () => {
  const items = accountMenuItems({ view: { active: a }, openSheet: null, noRail: false, ...actions });
  expect(items.map((item) => item.label)).toEqual(["a@example.test", "Sign out"]);
  expect(items[0].disabled).toBe(true);
  items[1].onSelect();
  expect(actions.signOut).toHaveBeenCalledWith("a");
});

it("with no rail beside the page, its ＋ can't be reached, so Add another account stays here", () => {
  const items = accountMenuItems({ view: { active: a }, openSheet: null, noRail: true, ...actions });
  expect(items.map((item) => item.label)).toEqual(["a@example.test", "Add another account", "Sign out"]);
  items[1].onSelect();
  expect(actions.add).toHaveBeenCalledWith();
});

it("an account whose sign-in ended says so, and its tap goes to the sign-in", () => {
  const items = accountMenuItems({ view: { active: { ...a, signIn: true as const } }, openSheet: null, noRail: false, ...actions });
  expect(items[0].subtitle).toBe("Sign in again");
  expect(items[0].disabled).toBe(false);
  items[0].onSelect();
  expect(actions.add).toHaveBeenCalledWith("a@example.test");
});

it("no rows on a page that isn't offered the sheet, or while nobody is signed in here", () => {
  expect(accountMenuItems({ view: { active: null }, openSheet: null, noRail: true, ...actions })).toEqual([]);
  expect(accountMenuItems({ view: null, openSheet: null, noRail: true, ...actions })).toEqual([]);
});

it("a connected MengBot API account is one identity row with one explicit Sign out, never a second Cloud login", () => {
  const openMengbot = vi.fn();
  const signOutMengbot = vi.fn();
  const onlyApi = accountMenuItems({ view: { active: null }, openSheet: null, noRail: false, ...actions, mengbot: { email: "api-owner@example.test" }, onMengbot: openMengbot, onSignOutMengbot: signOutMengbot });
  expect(onlyApi.map((item) => item.key)).toEqual(["mengbot-account", "accounts-sign-out"]);
  expect(onlyApi.map((item) => item.label)).toEqual(["api-owner@example.test", "Sign out"]);
  expect(onlyApi[0]).toMatchObject({ heading: "MengBot account", label: "api-owner@example.test", title: "api-owner@example.test", subtitle: "API enabled" });
  expect(onlyApi[0]!.checked).toBeUndefined();
  onlyApi[0]!.onSelect();
  expect(openMengbot).toHaveBeenCalledOnce();
  expect(actions.signOut).not.toHaveBeenCalled();
  onlyApi[1]!.onSelect();
  expect(signOutMengbot).toHaveBeenCalledOnce();
  expect(actions.signOut).not.toHaveBeenCalled();
});

it("with Cloud and API active, Cloud's email is the one identity row and API stays only a secondary status before Sign out", () => {
  const signOutMengbot = vi.fn();
  const items = accountMenuItems({ view: { active: a }, openSheet: null, noRail: true, ...actions, mengbot: { email: "api-owner@example.test" }, onMengbot: vi.fn(), onSignOutMengbot: signOutMengbot });
  expect(items.map((item) => item.key)).toEqual(["accounts-active", "accounts-add", "accounts-sign-out"]);
  expect(items[0]).toMatchObject({ heading: "MengBot account", label: a.email, checked: true, note: "Connected · API enabled" });
  expect(items[0]!.subtitle).toBeUndefined();
  expect(JSON.stringify(items)).not.toContain("api-owner@example.test");
  items[2]!.onSelect();
  expect(signOutMengbot).toHaveBeenCalledOnce();
  expect(actions.signOut).not.toHaveBeenCalled();
});

it("a Cloud-only account with the unified sign-out callback still uses it for the Sign out row", () => {
  const signOutMengbot = vi.fn();
  const items = accountMenuItems({ view: { active: a }, openSheet: null, noRail: false, ...actions, onSignOutMengbot: signOutMengbot });
  expect(items).toMatchObject([{ key: "accounts-active", heading: "Signed in as" }, { key: "accounts-sign-out" }]);
  items[1]!.onSelect();
  expect(signOutMengbot).toHaveBeenCalledOnce();
  expect(actions.signOut).not.toHaveBeenCalled();
});

it("without an API identity, Cloud's rows and heading are exactly as before", () => {
  const items = accountMenuItems({ view: { active: a }, openSheet: null, noRail: false, ...actions });
  expect(items).toMatchObject([{ key: "accounts-active", heading: "Signed in as" }, { key: "accounts-sign-out" }]);
});

it("another place's page shows no address, only the row that asks main for the sheet", () => {
  const openSheet = vi.fn();
  const items = accountMenuItems({ view: null, openSheet, noRail: false, ...actions });
  expect(items.map((item) => item.label)).toEqual(["Account and sign out"]);
  expect(JSON.stringify(items.map(({ label, subtitle, title }) => ({ label, subtitle, title })))).not.toContain("@");
  items[0].onSelect();
  expect(openSheet).toHaveBeenCalled();
});

it("what a click or sign-out that didn't go through says, in plain words", () => {
  expect(switchNote({ outcome: "moving" })).toContain("moving to the Cloud");
  expect(switchNote({ outcome: "gone" })).toContain("isn't signed in here");
  expect(switchNote({ outcome: "failed" })).toContain("Try again");
  expect(switchNote({ outcome: "switched" })).toBeNull();
  expect(switchNote({ outcome: "signed-out" })).toBeNull();
});

it("the Cloud row says Sign in while nobody is signed in here; any other page keeps its name", () => {
  expect(cloudRowLabel({ active: null })).toBe("Sign in");
  expect(cloudRowLabel({ active: { id: "b", email: "b@example.test" } })).toBe("Cloud");
  expect(cloudRowLabel(null)).toBe("Cloud");
});

it("Sign in from the You menu starts the Cloud's own sign-in, not Settings", async () => {
  const begin = vi.fn().mockResolvedValue({ status: "connecting" });
  const openExternal = vi.fn();
  await cloudSignIn({ begin, openExternal });
  expect(begin).toHaveBeenCalledOnce();
  expect(openExternal).not.toHaveBeenCalled();
});

it("when the device sign-in cannot start, the account page opens instead", async () => {
  const begin = vi.fn().mockRejectedValue(new Error("offline"));
  const openExternal = vi.fn();
  await cloudSignIn({ begin, openExternal });
  expect(openExternal).toHaveBeenCalledWith("https://cloud.mengbot.com.cn/account");
});

it("a browser build has no device bridge, so the account page opens", async () => {
  const openExternal = vi.fn();
  await cloudSignIn({ openExternal });
  expect(openExternal).toHaveBeenCalledWith("https://cloud.mengbot.com.cn/account");
});
