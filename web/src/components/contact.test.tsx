// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTACT_LIMITS, type ContactMessage } from "@/lib/contact";
import { Contact, type ContactCopy } from "./contact";

const copy: ContactCopy = {
  heading: {
    id: "h-contact",
    number: "06",
    title: "Sentinel contact title",
    command: "./contact --me",
  },
  lede: "Sentinel contact lede.",
  or: "Sentinel LinkedIn alternative.",
  linkedin: "Sentinel LinkedIn",
  newTab: "(new tab)",
  labels: {
    name: "Sentinel name label",
    email: "Sentinel email label",
    reason: "Sentinel reason legend",
    message: "Sentinel message label",
  },
  placeholders: {
    name: "Sentinel name placeholder",
    email: "Sentinel email placeholder",
    message: "Sentinel message placeholder",
  },
  reasons: [
    { value: "job", label: "Sentinel job reason" },
    { value: "freelance", label: "Sentinel freelance reason" },
    { value: "other", label: "Sentinel other reason" },
  ],
  send: "Sentinel send",
  sending: "Sentinel sending",
  allRequired: "Sentinel all required",
  validation: {
    name: "Sentinel name error",
    email: "Sentinel email error",
    message: "Sentinel message error",
  },
  error: {
    title: "Sentinel error title",
    body: " Sentinel error body",
  },
  success: {
    title: "Sentinel success title",
    body: "Sentinel success body",
    another: "Sentinel send another",
  },
};

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

function renderContact(submit = vi.fn<(values: ContactMessage) => Promise<void>>()) {
  const result = render(<Contact copy={copy} submit={submit} />);
  return { ...result, submit };
}

function fillValidForm() {
  fireEvent.change(screen.getByLabelText(copy.labels.name), {
    target: { value: "Sentinel visitor" },
  });
  fireEvent.change(screen.getByLabelText(copy.labels.email), {
    target: { value: "sentinel@example.test" },
  });
  fireEvent.change(screen.getByLabelText(copy.labels.message), {
    target: { value: "Sentinel message body" },
  });
}

afterEach(cleanup);

describe("Contact", () => {
  it("anchors the section and renders the heading in both personalities", () => {
    const { container } = renderContact();
    const section = container.querySelector("section#contact");

    expect(section).not.toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe("h-contact");
    expect(container.querySelector(".sec-n")?.textContent).toBe("06");
    expect(container.querySelector(".sec-n")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".sec-h h2 .d-only")?.textContent).toBe(copy.heading.title);
    expect(container.querySelector(".tcmd")?.textContent).toBe("./contact --me");
    expect(container.querySelector(".tcmd")?.getAttribute("style")).toContain("steps(14");
  });

  it("renders every field with a real label and the reasons as a radio group", () => {
    const { container } = renderContact();

    expect(screen.getByLabelText(copy.labels.name)).toBeTruthy();
    expect(screen.getByLabelText(copy.labels.email)).toBeTruthy();
    expect(screen.getByLabelText(copy.labels.message)).toBeTruthy();

    const group = screen.getByRole("group", { name: copy.labels.reason });
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend")?.textContent).toBe(copy.labels.reason);

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      expect(radio.getAttribute("type")).toBe("radio");
      expect(radio.getAttribute("name")).toBe("reason");
      expect((radio as HTMLInputElement).required).toBe(true);
    }
    expect((screen.getByLabelText("Sentinel job reason") as HTMLInputElement).checked).toBe(true);

    // Every control a person can reach is a real one.
    expect(container.querySelectorAll("form input, form textarea, form button")).not.toHaveLength(
      0,
    );
  });

  it("mirrors the server's length limits on the fields", () => {
    renderContact();

    expect(screen.getByLabelText(copy.labels.name).getAttribute("maxlength")).toBe(
      String(CONTACT_LIMITS.nameMax),
    );
    expect(screen.getByLabelText(copy.labels.email).getAttribute("maxlength")).toBe(
      String(CONTACT_LIMITS.emailMax),
    );
    expect(screen.getByLabelText(copy.labels.message).getAttribute("maxlength")).toBe(
      String(CONTACT_LIMITS.messageMax),
    );
  });

  it("points the LinkedIn alternative at a new tab with its new-tab hint", () => {
    const { container } = renderContact();
    const link = container.querySelector(".contact-aside a");

    expect(link?.getAttribute("href")).toBe("https://www.linkedin.com/in/fgrignon");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.textContent).toContain(copy.linkedin);
    expect(link?.textContent).toContain(copy.newTab);
  });

  it("shows the copy's messages for every empty required field and sends nothing", () => {
    const { submit } = renderContact();

    fireEvent.click(screen.getByRole("button", { name: copy.send }));

    expect(screen.getByText(copy.validation.name)).toBeTruthy();
    expect(screen.getByText(copy.validation.email)).toBeTruthy();
    expect(screen.getByText(copy.validation.message)).toBeTruthy();
    expect(screen.getByLabelText(copy.labels.name).getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(screen.getByLabelText(copy.labels.name));
    expect(submit).not.toHaveBeenCalled();
  });

  it("rejects an email without a domain and clears the error once it is valid", () => {
    const { submit } = renderContact();

    fireEvent.change(screen.getByLabelText(copy.labels.name), {
      target: { value: "Sentinel visitor" },
    });
    fireEvent.change(screen.getByLabelText(copy.labels.email), {
      target: { value: "not-an-email" },
    });
    fireEvent.change(screen.getByLabelText(copy.labels.message), {
      target: { value: "Sentinel message body" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));

    expect(screen.getByText(copy.validation.email)).toBeTruthy();
    expect(screen.queryByText(copy.validation.name)).toBeNull();
    expect(screen.queryByText(copy.validation.message)).toBeNull();
    expect(submit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(copy.labels.email), {
      target: { value: "sentinel@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));

    expect(screen.queryByText(copy.validation.email)).toBeNull();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("clears a field's message as soon as the visitor edits it", () => {
    renderContact();

    fireEvent.click(screen.getByRole("button", { name: copy.send }));
    expect(screen.getByText(copy.validation.name)).toBeTruthy();
    expect(screen.getByText(copy.validation.email)).toBeTruthy();
    expect(screen.getByText(copy.validation.message)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(copy.labels.name), {
      target: { value: "Sentinel visitor" },
    });

    expect(screen.queryByText(copy.validation.name)).toBeNull();
    expect(screen.getByLabelText(copy.labels.name).getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText(copy.validation.email)).toBeTruthy();
    expect(screen.getByText(copy.validation.message)).toBeTruthy();
  });

  it("goes through sending to success and can start another message", async () => {
    let resolveSubmit: (() => void) | undefined;
    const submit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    renderContact(submit);
    fillValidForm();
    fireEvent.click(screen.getByLabelText("Sentinel freelance reason"));
    fireEvent.click(screen.getByRole("button", { name: copy.send }));

    const sendingButton = screen.getByRole("button", { name: copy.sending });
    expect(sendingButton.getAttribute("aria-disabled")).toBe("true");
    expect(sendingButton).toHaveProperty("disabled", false);
    expect(sendingButton.querySelector(".spin")).not.toBeNull();
    for (const label of [copy.labels.name, copy.labels.email, copy.labels.message]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
    }
    for (const radio of screen.getAllByRole("radio")) {
      expect((radio as HTMLInputElement).disabled).toBe(true);
    }
    expect(submit).toHaveBeenCalledWith({
      name: "Sentinel visitor",
      email: "sentinel@example.test",
      reason: "freelance",
      message: "Sentinel message body",
      honeypot: "",
    });

    resolveSubmit?.();

    const panel = await screen.findByRole("status");
    expect(panel.textContent).toContain(copy.success.title);
    expect(panel.textContent).toContain(copy.success.body);
    expect(screen.queryByRole("button", { name: copy.send })).toBeNull();
    expect(panel.querySelector(".done-ico")).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(panel));

    fireEvent.click(screen.getByRole("button", { name: copy.success.another }));

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: copy.send })).toBeTruthy();
    expect((screen.getByLabelText(copy.labels.name) as HTMLInputElement).value).toBe("");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText(copy.labels.name)),
    );
    expect((screen.getByLabelText("Sentinel job reason") as HTMLInputElement).checked).toBe(true);
  });

  it("keeps the form and its values when the submission fails", async () => {
    const submit = vi.fn(() => Promise.reject(new Error("delivery failed")));
    renderContact(submit);
    fillValidForm();
    fireEvent.click(screen.getByLabelText("Sentinel other reason"));
    fireEvent.click(screen.getByRole("button", { name: copy.send }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(copy.error.title);
    expect(alert.textContent).toContain(copy.error.body.trim());
    expect(alert.className).toContain("n-err");
    await waitFor(() => expect(document.activeElement).toBe(alert));

    expect((screen.getByLabelText(copy.labels.name) as HTMLInputElement).value).toBe(
      "Sentinel visitor",
    );
    expect((screen.getByLabelText(copy.labels.email) as HTMLInputElement).value).toBe(
      "sentinel@example.test",
    );
    expect((screen.getByLabelText("Sentinel other reason") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: copy.send })).toHaveProperty("disabled", false);
  });

  it("hides the honeypot from assistive technology and the tab order", () => {
    const { container } = renderContact();
    const honeypot = container.querySelector(".honeypot");
    const input = honeypot?.querySelector("input");

    expect(honeypot?.getAttribute("aria-hidden")).toBe("true");
    expect(honeypot?.querySelector("label")).toBeNull();
    expect(input?.getAttribute("name")).toBe("hp_check");
    expect(input?.getAttribute("tabindex")).toBe("-1");
    expect(input?.getAttribute("autocomplete")).toBe("off");
    expect(container.textContent).not.toContain("Company");

    // Three textboxes for a visitor: name, email and message.
    expect(screen.getAllByRole("textbox")).toHaveLength(3);
  });

  it("renders no personal email address or phone number", () => {
    const { container } = renderContact();
    const text = container.textContent ?? "";

    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(PHONE_PATTERN);
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
  });
});
