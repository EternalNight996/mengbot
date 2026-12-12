// One place for the rules of a person's own account password: the dashboard's first-time
// "set a password" (an email-code sign-up never chose one) and the ordinary "change it"
// path both ask here, so the two cannot drift apart.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 200;

/** Why this string cannot be a new password; null when it can. */
export function newPasswordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "密码至少 " + PASSWORD_MIN_LENGTH + " 位";
  if (password.length > PASSWORD_MAX_LENGTH) return "密码不能超过 " + PASSWORD_MAX_LENGTH + " 位";
  return null;
}

/**
 * Decide a change before any write. `hasPassword` is false for an account that never
 * chose a password (email-code sign-up, imported Cloud account): the signed-in session
 * is proof enough to set the first one. Once it is set, the current password is required.
 */
export function passwordChangeProblem(input: {
  hasPassword: boolean;
  newPassword: string;
  oldPasswordMatches: boolean;
  newPasswordMatchesOld: boolean;
}): { status: number; error: string } | null {
  const format = newPasswordProblem(input.newPassword);
  if (format) return { status: 400, error: format };
  if (input.hasPassword && !input.oldPasswordMatches) return { status: 401, error: "当前密码不正确" };
  if (input.hasPassword && input.newPasswordMatchesOld) return { status: 400, error: "新密码不能与当前密码相同" };
  return null;
}
