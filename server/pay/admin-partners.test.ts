import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(join(import.meta.dirname, "admin.html"), "utf8");

describe("the external access page form", () => {
  it("marks required fields with a red asterisk and gives each one an error slot", () => {
    for (const input of ["ocName", "ocUris", "whName", "whUrl"]) {
      expect(html, input + " is required").toMatch(new RegExp(`class="pp-field req"><span>[^<]*</span><input id="${input}"[^>]*required`));
    }
    expect((html.match(/<em class="pp-err"><\/em>/g) || []).length).toBeGreaterThanOrEqual(4);
    expect(html).toContain('.pp-field.req > span::after{content:"*";color:#d92d20');
  });

  it("paints the field, its label and the message red when the value is wrong", () => {
    expect(html).toContain("#page-partners .pp-field.invalid input,#page-partners .pp-field.invalid select{border-color:#d92d20");
    expect(html).toContain("#page-partners .pp-field .pp-err{position:absolute");
    expect(html).toContain(".pm-card label.pm-field.invalid input[type=text],.pm-card label.pm-field.invalid textarea{border-color:#d92d20");
    expect(html).toContain(".pm-card .pm-msg.bad{color:#b42318}");
  });

  it("mirrors the server's redirect_uri and webhook url rules before submitting", () => {
    expect(html).toContain("function ppRedirectUriProblem(");
    expect(html).toContain("必须是 https（回环地址可用 http）");
    expect(html).toContain("function ppWebhookUrlProblem(");
    expect(html).toContain("必须是 https（回环地址可用 http 调试）");
    // Both create paths must validate and bail out before the request.
    expect(html).toMatch(/if\(!name \|\| uriProblem\)\{ ppFirstInvalid/);
    expect(html).toMatch(/if\(!name \|\| urlProblem\)\{ ppFirstInvalid/);
    // The edit modal validates the same two fields.
    expect(html).toMatch(/if\(!name \|\| uriProblem\)\{ ppFirstInvalid\(modal\)/);
  });

  it("clears the red state as soon as the field is edited", () => {
    expect(html).toContain("document.addEventListener('input'");
    expect(html).toContain("ppSetError(event.target, '')");
  });

  it("shows secrets only inside the password dialog, never in the page body", () => {
    expect(html).toContain('id="secretModal"');
    expect(html).toContain('id="smPasswordStep"');
    expect(html).toContain('id="smSecretStep"');
    expect(html).toContain("function submitReveal()");
    expect(html).toContain("showSecretInModal(");
    // The reveal, create and rotate paths must not paste a secret into a page-level message.
    expect(html).not.toContain("secret（只显示一次，请立刻复制）：<code>");
    expect(html).not.toContain("新 secret（只显示一次）：<code>");
    expect(html).not.toContain("当前 secret（");
  });
});
