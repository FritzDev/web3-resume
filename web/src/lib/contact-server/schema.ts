import { z } from "zod";
import { CONTACT_LIMITS, CONTACT_REASONS, EMAIL_PATTERN } from "@/lib/contact";

/**
 * The request body of `POST /api/contact`. The browser's checks are a
 * convenience; this schema is the check. `strictObject` refuses unknown keys,
 * and every text field is trimmed and capped before anything reads it, so
 * nothing oversized reaches the email provider or a log line.
 */
export const contactBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(CONTACT_LIMITS.nameMax),
  email: z.string().trim().max(CONTACT_LIMITS.emailMax).regex(EMAIL_PATTERN),
  reason: z.enum(CONTACT_REASONS),
  message: z.string().trim().min(1).max(CONTACT_LIMITS.messageMax),
  /** Left empty by every real visitor; `handleContact` drops a filled one before this runs. */
  honeypot: z.string().max(CONTACT_LIMITS.messageMax).optional(),
});

export type ContactBody = z.infer<typeof contactBodySchema>;
