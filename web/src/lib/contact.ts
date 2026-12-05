import type { ContactReason } from "@/content/schema";

/** What the form sends, independent of how it is delivered. */
export type ContactMessage = {
  name: string;
  email: string;
  reason: ContactReason;
  message: string;
  /** Honeypot: a real visitor leaves it empty; a bot that fills it is silently dropped. */
  honeypot?: string;
};

export type ContactField = "name" | "email" | "message";

export type ContactValidation = Partial<Record<ContactField, string>>;

/** A message the stub cannot deliver; the form turns it into the error state. */
export class ContactSubmitError extends Error {
  constructor(message = "The contact message could not be delivered") {
    super(message);
    this.name = "ContactSubmitError";
  }
}

/** How long the stand-in takes, so `sending` is visible in the UI and in tests. */
export const CONTACT_SUBMIT_DELAY_MS = 700;

/**
 * Reserved TLD that can never receive mail (RFC 2606). Until milestone M6 adds
 * delivery, the stub rejects it so the error state is reachable in tests and
 * for anyone who types an undeliverable address.
 */
export const UNDELIVERABLE_SUFFIX = ".invalid";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client-side checks, with the messages the form shows under each field. */
export function validateContact(
  values: Pick<ContactMessage, ContactField>,
  messages: Record<ContactField, string>,
): ContactValidation {
  const errors: ContactValidation = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const message = values.message.trim();

  if (name === "") {
    errors.name = messages.name;
  }

  if (email === "" || !EMAIL_PATTERN.test(email)) {
    errors.email = messages.email;
  }

  if (message === "") {
    errors.message = messages.message;
  }

  return errors;
}

/**
 * The submit function milestone M6 replaces with real delivery. It waits a
 * moment so the form's `sending` state is visible, drops honeypot submissions
 * as if they had succeeded, and rejects reserved `.invalid` addresses.
 */
export async function submitContact(values: ContactMessage): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, CONTACT_SUBMIT_DELAY_MS));

  if ((values.honeypot ?? "").trim() !== "") {
    return;
  }

  if (values.email.trim().toLowerCase().endsWith(UNDELIVERABLE_SUFFIX)) {
    throw new ContactSubmitError();
  }
}
