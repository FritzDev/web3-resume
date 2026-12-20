import { getContactConfig } from "@/lib/env";
import { getAbuseStore } from "@/lib/store";
import type { ContactDeps } from "./handler";
import { createResendMailer } from "./resend";

/**
 * The real collaborators of the route, built per request from the environment
 * (the store memoises itself). Without the three contact variables the mailer
 * is `null` and the route answers with its error state, so a preview or a
 * local run without a provider still renders and responds.
 */
export function getContactDeps(): ContactDeps {
  const config = getContactConfig();
  return {
    store: getAbuseStore(),
    mailer: config === undefined ? null : createResendMailer(config),
    now: Date.now,
  };
}
