"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { ContactReason } from "@/content/schema";
import {
  CONTACT_LIMITS,
  type ContactMessage,
  type ContactValidation,
  submitContact,
  validateContact,
} from "@/lib/contact";
import { LINKEDIN_URL } from "@/lib/links";
import { SectionHeading, type SectionHeadingCopy } from "./section-heading";

export type ContactReasonOption = {
  value: ContactReason;
  label: string;
};

/** Every visible string in the contact section, already translated. */
export type ContactCopy = {
  heading: SectionHeadingCopy;
  lede: string;
  or: string;
  linkedin: string;
  newTab: string;
  labels: {
    name: string;
    email: string;
    reason: string;
    message: string;
  };
  placeholders: {
    name: string;
    email: string;
    message: string;
  };
  reasons: ContactReasonOption[];
  send: string;
  sending: string;
  allRequired: string;
  validation: {
    name: string;
    email: string;
    message: string;
  };
  error: {
    title: string;
    body: string;
  };
  success: {
    title: string;
    body: string;
    another: string;
  };
};

export type ContactProps = {
  copy: ContactCopy;
  /** Swap point for delivery; defaults to the `POST /api/contact` call in `@/lib/contact`. */
  submit?: (values: ContactMessage) => Promise<void>;
};

type FormState = "idle" | "sending" | "success" | "error";

function WarningIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4M12 17h.01" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

/**
 * The contact form: name, email, a reason radio group and a message, then the
 * `idle` → `sending` → `success | error` states from SPEC §6. Delivery is the
 * one swappable piece; everything else, copy included, comes from the props so
 * both personalities and both languages render from the same markup.
 */
export function Contact({ copy, submit = submitContact }: ContactProps) {
  const [state, setState] = useState<FormState>("idle");
  const [reason, setReason] = useState<ContactReason>(copy.reasons[0]?.value ?? "job");
  const [errors, setErrors] = useState<ContactValidation>({});
  const [honeypotValue, setHoneypotValue] = useState("");

  const uid = useId();
  const ids = {
    name: `${uid}-name`,
    email: `${uid}-email`,
    message: `${uid}-message`,
    nameError: `${uid}-name-error`,
    emailError: `${uid}-email-error`,
    messageError: `${uid}-message-error`,
    status: `${uid}-status`,
  };

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const focusNameAfterReset = useRef(false);

  const sending = state === "sending";

  // Every transition replaces or disables the control that held focus: the
  // success panel, the alert or the remounted form takes it back.
  useEffect(() => {
    if (state === "success") {
      successRef.current?.focus();
    } else if (state === "error") {
      errorRef.current?.focus();
    } else if (focusNameAfterReset.current) {
      focusNameAfterReset.current = false;
      nameRef.current?.focus();
    }
  }, [state]);

  function clearError(field: keyof ContactValidation) {
    setErrors((previous) => {
      if (previous[field] === undefined) {
        return previous;
      }
      const next = { ...previous };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (sending) {
      return;
    }

    const values: ContactMessage = {
      name: nameRef.current?.value ?? "",
      email: emailRef.current?.value ?? "",
      reason,
      message: messageRef.current?.value ?? "",
      honeypot: honeypotValue,
    };

    const nextErrors = validateContact(values, copy.validation);
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name) {
        nameRef.current?.focus();
      } else if (nextErrors.email) {
        emailRef.current?.focus();
      } else {
        messageRef.current?.focus();
      }
      return;
    }

    setState("sending");

    try {
      await submit(values);
      setState("success");
    } catch {
      setState("error");
    }
  }

  function sendAnother() {
    focusNameAfterReset.current = true;
    setState("idle");
    setErrors({});
    setReason(copy.reasons[0]?.value ?? "job");
    setHoneypotValue("");
  }

  return (
    <section id="contact" className="sec" aria-labelledby={copy.heading.id}>
      <div className="wrap">
        <SectionHeading {...copy.heading} />
        <div className="contact">
          <div className="contact-aside">
            <p>{copy.lede}</p>
            <p className="hint contact-or">{copy.or}</p>
            <a
              className="btn btn-ghost btn-sm"
              href={LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.linkedin} <span aria-hidden="true">↗</span>
              <span className="sr-only"> {copy.newTab}</span>
            </a>
          </div>

          <div>
            {state === "success" ? (
              <div className="done" role="status" id={ids.status} ref={successRef} tabIndex={-1}>
                <span className="done-ico">
                  <CheckIcon />
                </span>
                <h3>{copy.success.title}</h3>
                <p>{copy.success.body}</p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={sendAnother}>
                  {copy.success.another}
                </button>
              </div>
            ) : (
              <form
                className="form"
                onSubmit={handleSubmit}
                noValidate
                aria-busy={sending || undefined}
              >
                <div className="field-row">
                  <div className="field">
                    <label htmlFor={ids.name}>{copy.labels.name}</label>
                    <input
                      ref={nameRef}
                      className="input"
                      id={ids.name}
                      name="name"
                      autoComplete="name"
                      maxLength={CONTACT_LIMITS.nameMax}
                      placeholder={copy.placeholders.name}
                      required
                      disabled={sending}
                      onChange={() => clearError("name")}
                      aria-invalid={errors.name ? true : undefined}
                      aria-describedby={errors.name ? ids.nameError : undefined}
                    />
                    {errors.name ? (
                      <p className="field-error" id={ids.nameError}>
                        {errors.name}
                      </p>
                    ) : null}
                  </div>

                  <div className="field">
                    <label htmlFor={ids.email}>{copy.labels.email}</label>
                    <input
                      ref={emailRef}
                      className="input"
                      id={ids.email}
                      name="email"
                      type="email"
                      autoComplete="email"
                      maxLength={CONTACT_LIMITS.emailMax}
                      placeholder={copy.placeholders.email}
                      required
                      disabled={sending}
                      onChange={() => clearError("email")}
                      aria-invalid={errors.email ? true : undefined}
                      aria-describedby={errors.email ? ids.emailError : undefined}
                    />
                    {errors.email ? (
                      <p className="field-error" id={ids.emailError}>
                        {errors.email}
                      </p>
                    ) : null}
                  </div>
                </div>

                <fieldset className="field">
                  <legend>{copy.labels.reason}</legend>
                  <div className="reasons">
                    {copy.reasons.map((option) => {
                      const id = `${uid}-reason-${option.value}`;

                      return (
                        <div className="reason" key={option.value}>
                          <input
                            type="radio"
                            name="reason"
                            id={id}
                            value={option.value}
                            checked={reason === option.value}
                            onChange={() => setReason(option.value)}
                            disabled={sending}
                            required
                          />
                          <label htmlFor={id}>{option.label}</label>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="field">
                  <label htmlFor={ids.message}>{copy.labels.message}</label>
                  <textarea
                    ref={messageRef}
                    className="input"
                    id={ids.message}
                    name="message"
                    maxLength={CONTACT_LIMITS.messageMax}
                    placeholder={copy.placeholders.message}
                    required
                    disabled={sending}
                    onChange={() => clearError("message")}
                    aria-invalid={errors.message ? true : undefined}
                    aria-describedby={errors.message ? ids.messageError : undefined}
                  />
                  {errors.message ? (
                    <p className="field-error" id={ids.messageError}>
                      {errors.message}
                    </p>
                  ) : null}
                </div>

                {/* Honeypot: off-screen, out of the tab order and hidden from assistive
                    technology. A neutral name keeps autofill from filling it. */}
                <div className="honeypot" aria-hidden="true">
                  <input
                    name="hp_check"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypotValue}
                    onChange={(event) => setHoneypotValue(event.target.value)}
                  />
                </div>

                {state === "error" ? (
                  <div className="notice n-err" role="alert" ref={errorRef} tabIndex={-1}>
                    <WarningIcon />
                    <div>
                      <b>{copy.error.title}</b>
                      {copy.error.body}
                    </div>
                  </div>
                ) : null}

                <div className="form-foot">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    aria-disabled={sending || undefined}
                  >
                    {sending ? <span className="spin" aria-hidden="true" /> : null}
                    {sending ? copy.sending : copy.send}
                  </button>
                  <p className="hint">{copy.allRequired}</p>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
