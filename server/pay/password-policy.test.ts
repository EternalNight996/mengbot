import { describe, expect, it } from "vitest";

import { newPasswordProblem, passwordChangeProblem, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password-policy.ts";

describe("account password rules", () => {
  it("requires at least eight characters and nothing absurdly long", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(newPasswordProblem("short")).toBe("密码至少 8 位");
    expect(newPasswordProblem("12345678")).toBeNull();
    expect(newPasswordProblem("x".repeat(PASSWORD_MAX_LENGTH + 1))).toBe("密码不能超过 " + PASSWORD_MAX_LENGTH + " 位");
  });

  it("lets an account without a password set the first one from its signed-in session", () => {
    expect(passwordChangeProblem({ hasPassword: false, newPassword: "first-pass", oldPasswordMatches: false, newPasswordMatchesOld: false })).toBeNull();
  });

  it("still enforces the format on a first-time set", () => {
    expect(passwordChangeProblem({ hasPassword: false, newPassword: "", oldPasswordMatches: false, newPasswordMatchesOld: false })).toEqual({ status: 400, error: "密码至少 8 位" });
  });

  it("requires the current password once one is set", () => {
    expect(passwordChangeProblem({ hasPassword: true, newPassword: "a-new-password", oldPasswordMatches: false, newPasswordMatchesOld: false })).toEqual({ status: 401, error: "当前密码不正确" });
    expect(passwordChangeProblem({ hasPassword: true, newPassword: "a-new-password", oldPasswordMatches: true, newPasswordMatchesOld: false })).toBeNull();
  });

  it("refuses to reuse the current password", () => {
    expect(passwordChangeProblem({ hasPassword: true, newPassword: "same-password", oldPasswordMatches: true, newPasswordMatchesOld: true })).toEqual({ status: 400, error: "新密码不能与当前密码相同" });
  });
});
