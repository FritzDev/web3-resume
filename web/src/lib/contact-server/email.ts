import type { ContactReason } from "@/content/schema";
import type { ContactBody } from "./schema";

/** The mail a visitor's message becomes: plain text only, no HTML part. */
export type ContactMail = {
  /** The visitor's address: the owner's reply goes there. */
  replyTo: string;
  subject: string;
  text: string;
};

const REASON_LABEL: Record<ContactReason, string> = {
  job: "Job opportunity",
  freelance: "Freelance project",
  other: "Other",
};

/** Control and format characters (line breaks, bidi overrides, zero-width) and the Unicode line separators. */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** A field that must stay on one line, so it cannot fake another line of the mail. */
function oneLine(value: string): string {
  return value.replace(UNSAFE_CHARACTERS, " ").replace(/\s+/g, " ").trim();
}

/**
 * What the body drops: control characters, the Unicode line separators, the
 * bidi embedding, override and isolate characters, and the invisible spaces
 * (zero-width space, word joiner, BOM). Zero-width joiners and non-joiners stay:
 * they build emoji sequences and spell Persian and Indic text.
 */
const UNSAFE_BODY_CHARACTERS = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069\u200B\u2060\uFEFF]/gu;

/** The free-text body: line breaks and tabs kept, controls and bidi overrides dropped. */
function bodyText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(UNSAFE_BODY_CHARACTERS, (character) =>
      character === "\n" || character === "\t" ? character : "",
    );
}

/**
 * Builds the mail from a validated message. The email goes out as plain text
 * only, so there is no markup for the visitor's words to inject into; what is
 * left to neutralise is the structure: the subject comes from the reason enum
 * and never from visitor text, the header lines are single-line, and the
 * message loses control and bidi characters.
 */
export function composeContactMail(body: ContactBody): ContactMail {
  const reason = REASON_LABEL[body.reason];
  const text = [
    `Name: ${oneLine(body.name)}`,
    `Email: ${oneLine(body.email)}`,
    `Reason: ${reason}`,
    "",
    bodyText(body.message),
    "",
    "-- Sent from the resume site's contact form.",
  ].join("\n");

  return { replyTo: body.email, subject: `Resume site: ${reason}`, text };
}
