import { readJsonBody } from "@/lib/http";
import {
  type AbuseStore,
  CONTACT_ABUSE_LIMITS,
  clientIpFrom,
  contactIpKey,
  IP_WINDOW_SECONDS,
} from "@/lib/store";
import { composeContactMail } from "./email";
import type { ContactMailer } from "./resend";
import { contactBodySchema } from "./schema";

/**
 * The logic of `POST /api/contact`. The route is a thin wrapper; everything
 * that decides is here, with its collaborators passed in, so each rejection
 * path is a plain unit test.
 *
 * Every check runs on the server, cheapest first: the body and its fields
 * (garbage costs nothing and counts against nobody), the honeypot (answered as
 * a success, never sent, never counted), then the per-IP limit before the one
 * thing that costs anything, the call to the email provider.
 *
 * Nothing about the message is stored here: the only copy is the one the email
 * provider keeps. The store holds a counter per network, never a message.
 */

export type ContactDeps = {
  store: AbuseStore;
  /** `null` when the email provider is not configured. */
  mailer: ContactMailer | null;
  /** Milliseconds since the epoch. */
  now: () => number;
};

/**
 * What the body of a refusal says: a code and nothing else (plus `retryAfter`
 * for a limit the visitor can wait out). No field name, no provider message.
 */
export type ContactErrorBody = {
  error: "invalid" | "rate_limited" | "error";
  retryAfter?: number;
};

const NO_STORE = { "cache-control": "no-store" } as const;

function respond(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function fail(status: number, body: ContactErrorBody, headers?: Record<string, string>): Response {
  return respond(status, body, headers);
}

/** What a log line may say about a failure: its class, never its message. */
function logFailure(stage: "delivery" | "route", error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(`[contact] ${stage} failed: ${name}`);
}

/** A filled honeypot, whatever else the body holds. */
function isHoneypotFilled(body: unknown): boolean {
  if (typeof body !== "object" || body === null || !("honeypot" in body)) {
    return false;
  }
  const value = (body as { honeypot: unknown }).honeypot;
  return typeof value === "string" && value.trim() !== "";
}

export async function handleContact(
  request: Request,
  resolveDeps: () => ContactDeps,
): Promise<Response> {
  try {
    const deps = resolveDeps();
    const raw = await readJsonBody(request);

    // A bot that fills the hidden field is told it worked, and nothing is sent.
    if (isHoneypotFilled(raw)) {
      return respond(200, { ok: true });
    }

    const parsed = contactBodySchema.safeParse(raw);
    if (!parsed.success) {
      return fail(400, { error: "invalid" });
    }

    if (deps.mailer === null) {
      console.error("[contact] the email provider is not configured: messages cannot be sent");
      return fail(500, { error: "error" });
    }

    const limit = await deps.store.consumeQuota(
      contactIpKey(clientIpFrom(request.headers)),
      CONTACT_ABUSE_LIMITS.perIpPerHour,
      IP_WINDOW_SECONDS,
    );
    if (!limit.allowed) {
      const retryAfter = Math.max(1, limit.resetAt - Math.floor(deps.now() / 1000));
      return fail(
        429,
        { error: "rate_limited", retryAfter },
        { "retry-after": String(retryAfter) },
      );
    }

    try {
      await deps.mailer(composeContactMail(parsed.data));
    } catch (error) {
      logFailure("delivery", error);
      return fail(502, { error: "error" });
    }

    return respond(200, { ok: true });
  } catch (error) {
    logFailure("route", error);
    return fail(500, { error: "error" });
  }
}
