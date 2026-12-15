import { expect, it, vi } from "vitest";
import { signOutMengBotAccount } from "./mengbot-signout";

const signedOutCloud = async () => ({ outcome: "signed-out" as const, view: { active: null } });

it("signs out both grants and reports each confirmed result", async () => {
  const api = { signOut: vi.fn(async () => ({ status: "signed-out" })) };
  const cloud = vi.fn(signedOutCloud);
  const outcome = await signOutMengBotAccount({ api, cloud });
  expect(api.signOut).toHaveBeenCalledExactlyOnceWith();
  expect(cloud).toHaveBeenCalledExactlyOnceWith();
  expect(outcome).toEqual({ api: { attempted: true, ok: true }, cloud: { attempted: true, ok: true, result: { outcome: "signed-out", view: { active: null } } } });
});

it("an API-only sign-out never calls the Cloud bridge", async () => {
  const api = { signOut: vi.fn(async () => ({ status: "signed-out" })) };
  const cloud = vi.fn(signedOutCloud);
  const outcome = await signOutMengBotAccount({ api });
  expect(api.signOut).toHaveBeenCalledOnce();
  expect(cloud).not.toHaveBeenCalled();
  expect(outcome.cloud).toEqual({ attempted: false, ok: true });
});

it("still calls the API sign-out when Cloud rejects or throws, and still calls Cloud when the API rejects", async () => {
  const api = { signOut: vi.fn(async () => { throw new Error("api refused"); }) };
  const cloud = vi.fn(async () => { throw new Error("cloud offline"); });
  const first = await signOutMengBotAccount({ api, cloud });
  expect(api.signOut).toHaveBeenCalledOnce();
  expect(cloud).toHaveBeenCalledOnce();
  expect(first.api).toMatchObject({ attempted: true, ok: false });
  expect(first.cloud).toMatchObject({ attempted: true, ok: false });

  const apiOk = { signOut: vi.fn(async () => ({ status: "signed-out" })) };
  const cloudThrows = vi.fn(async () => { throw new Error("cloud offline"); });
  const second = await signOutMengBotAccount({ api: apiOk, cloud: cloudThrows });
  expect(apiOk.signOut).toHaveBeenCalledOnce();
  expect(cloudThrows).toHaveBeenCalledOnce();
  expect(second.api).toMatchObject({ attempted: true, ok: true });
  expect(second.cloud).toMatchObject({ attempted: true, ok: false });

  const apiThrows = { signOut: vi.fn(() => { throw new Error("api refused synchronously"); }) };
  const cloudOk = vi.fn(signedOutCloud);
  const third = await signOutMengBotAccount({ api: apiThrows, cloud: cloudOk });
  expect(apiThrows.signOut).toHaveBeenCalledOnce();
  expect(cloudOk).toHaveBeenCalledOnce();
  expect(third.api).toMatchObject({ attempted: true, ok: false });
  expect(third.cloud).toMatchObject({ attempted: true, ok: true });
});

it("never treats an unconfirmed or still-connected API response as signed out, but keeps a revocation warning honest", async () => {
  for (const status of ["connected", "waiting", "error", "signed-in", undefined]) {
    const outcome = await signOutMengBotAccount({ api: { signOut: async () => ({ status }) } });
    expect(outcome.api).toMatchObject({ attempted: true, ok: false });
  }
  const warned = await signOutMengBotAccount({ api: { signOut: async () => ({ status: "signed-out", warning: "revoke_failed" }) } });
  expect(warned.api).toEqual({ attempted: true, ok: true, warning: "revoke_failed" });
  const missing = await signOutMengBotAccount({ api: {} });
  expect(missing.api).toMatchObject({ attempted: true, ok: false });
});

it("keeps the Cloud result for partial failures and only counts signed-out or switched as confirmed", async () => {
  const moved = { outcome: "moving" as const, view: { active: { id: "a", email: "a@example.test" } } };
  const outcome = await signOutMengBotAccount({ api: { signOut: async () => ({ status: "signed-out" }) }, cloud: async () => moved });
  expect(outcome.api.ok).toBe(true);
  expect(outcome.cloud).toEqual({ attempted: true, ok: false, result: moved });
  const switched = { outcome: "switched" as const, view: { active: { id: "b", email: "b@example.test" } } };
  const next = await signOutMengBotAccount({ cloud: async () => switched });
  expect(next.cloud).toEqual({ attempted: true, ok: true, result: switched });
});
