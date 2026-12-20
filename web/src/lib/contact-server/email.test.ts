import { describe, expect, it } from "vitest";
import { composeContactMail } from "./email";
import type { ContactBody } from "./schema";

const body: ContactBody = {
  name: "Ada Visitor",
  email: "ada@example.test",
  reason: "freelance",
  message: "Hello,\nI would like to talk.",
};

describe("composeContactMail", () => {
  it("builds a plain-text mail with the reason in the subject and the visitor as reply-to", () => {
    const mail = composeContactMail(body);

    expect(mail.subject).toBe("Resume site: Freelance project");
    expect(mail.replyTo).toBe("ada@example.test");
    expect(mail.text).toContain("Name: Ada Visitor");
    expect(mail.text).toContain("Email: ada@example.test");
    expect(mail.text).toContain("Reason: Freelance project");
    expect(mail.text).toContain("Hello,\nI would like to talk.");
  });

  it.each([
    ["job", "Resume site: Job opportunity"],
    ["freelance", "Resume site: Freelance project"],
    ["other", "Resume site: Other"],
  ] as const)("titles the %s reason", (reason, subject) => {
    expect(composeContactMail({ ...body, reason }).subject).toBe(subject);
  });

  it("never takes the subject from visitor text", () => {
    const mail = composeContactMail({
      ...body,
      name: "Bcc: victim@example.test",
      message: "Subject: hijack",
    });

    expect(mail.subject).toBe("Resume site: Freelance project");
  });

  it("keeps a name on one line, so it cannot fake another header line", () => {
    const mail = composeContactMail({ ...body, name: "Ada\r\nReason: Job opportunity\u2028x" });
    const lines = mail.text.split("\n");

    expect(lines[0]).toBe("Name: Ada Reason: Job opportunity x");
    expect(lines.filter((line) => line.startsWith("Reason:"))).toEqual([
      "Reason: Freelance project",
    ]);
  });

  it("keeps the message's line breaks and drops control and bidi characters", () => {
    const mail = composeContactMail({
      ...body,
      message: "one\r\ntwo\rthree\tx\u0000y\u202Ez\u200Bw",
    });

    expect(mail.text).toContain("one\ntwo\nthree\txyzw");
  });

  it("keeps zero-width joiners: emoji sequences and Persian text survive", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const persian = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645";
    const mail = composeContactMail({ ...body, message: `${family} ${persian}` });

    expect(mail.text).toContain(`${family} ${persian}`);
  });

  it("sends markup as inert text: there is no HTML part to run it in", () => {
    const mail = composeContactMail({ ...body, message: '<img src=x onerror="alert(1)">' });

    expect(mail.text).toContain('<img src=x onerror="alert(1)">');
    expect(Object.keys(mail).sort()).toEqual(["replyTo", "subject", "text"]);
  });
});
