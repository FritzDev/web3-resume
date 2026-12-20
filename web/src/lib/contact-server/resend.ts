import type { ContactMail } from "./email";

const RESEND_URL = "https://api.resend.com/emails";
export const RESEND_TIMEOUT_MS = 8000;

/** Sends one contact mail; throws `ContactDeliveryError` when it could not. */
export type ContactMailer = (mail: ContactMail) => Promise<void>;

/** The provider refused, failed or did not answer. Carries nothing of the provider's reply. */
export class ContactDeliveryError extends Error {
  constructor() {
    super("The email provider could not deliver the contact message");
    this.name = "ContactDeliveryError";
  }
}

export type ResendConfig = {
  /** Server only: never log it, never return it. */
  apiKey: string;
  from: string;
  to: string;
};

/**
 * A mailer on Resend's REST API (`POST /emails`), with `fetch` rather than an
 * SDK: one call, no dependency, and the request is visible in the tests. The
 * provider's reply is never read beyond its status, because an error body can
 * echo the request, which holds the visitor's message and the owner's address.
 */
export function createResendMailer(
  config: ResendConfig,
  fetchImpl: typeof fetch = fetch,
): ContactMailer {
  return async (mail) => {
    let response: Response;
    try {
      response = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: config.from,
          to: [config.to],
          reply_to: mail.replyTo,
          subject: mail.subject,
          text: mail.text,
        }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
    } catch {
      throw new ContactDeliveryError();
    }
    if (!response.ok) {
      throw new ContactDeliveryError();
    }
  };
}
