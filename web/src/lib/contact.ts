import type { ContactReason } from "@/content/schema";

/**
 * The limits the form and the server share. The browser only mirrors them
 * (`maxLength`); `POST /api/contact` enforces them.
 */
export const CONTACT_LIMITS = {
  nameMax: 100,
  /** The longest address SMTP allows (RFC 5321). */
  emailMax: 254,
  messageMax: 5000,
} as const;

/** The reasons the server accepts, in the order the form lists them. */
export const CONTACT_REASONS = [
  "job",
  "freelance",
  "other",
] as const satisfies readonly ContactReason[];

/** The route `submitContact` posts to. */
export const CONTACT_ENDPOINT = "/api/contact";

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

/** A message the server did not accept or could not deliver; the form turns it into the error state. */
export class ContactSubmitError extends Error {
  constructor(message = "The contact message could not be delivered") {
    super(message);
    this.name = "ContactSubmitError";
  }
}

/** How long the browser waits for the route: past the server's own provider timeout. */
export const CONTACT_REQUEST_TIMEOUT_MS = 20_000;

/**
 * The one rule for an email address, used by the form and by the server's
 * schema so the two can never disagree. Unicode letters are allowed (accented
 * local parts, internationalised domains); it needs one `@`, no whitespace, no
 * control or format characters (bidi overrides, zero-width), no
 * characters that could break out of an address field, and a domain of at least
 * two non-empty labels. Whether the mailbox exists is the provider's business.
 */
export const EMAIL_PATTERN =
  /^[^\s@<>",;\p{Cc}\p{Cf}]+@[^\s@<>",;.\p{Cc}\p{Cf}]+(?:\.[^\s@<>",;.\p{Cc}\p{Cf}]+)+$/u;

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
 * Posts the message to `POST /api/contact`. Every refusal (invalid, rate
 * limited, provider down, no network) ends in the same `ContactSubmitError`:
 * the form shows one error state and the browser learns nothing about which
 * server check said no. The honeypot is sent along, so the server decides.
 */
export async function submitContact(
  values: ContactMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(CONTACT_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
      signal: AbortSignal.timeout(CONTACT_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ContactSubmitError();
  }

  if (!response.ok) {
    throw new ContactSubmitError();
  }
}
