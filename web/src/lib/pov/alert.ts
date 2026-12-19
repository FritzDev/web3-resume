/**
 * The low-balance alert: one short JSON POST to a webhook, which Slack, Discord
 * and most chat and paging tools accept (`text` is Slack's field, `content`
 * Discord's). A webhook was chosen over email because it needs nothing from the
 * contact form's provider: the relayer's alert must keep working while the
 * contact form is unconfigured or its provider is the thing that is down.
 *
 * The webhook URL is a secret (anyone holding it can post to the channel), so
 * it is never logged and a failure reports only its class.
 */

export type Alerter = (message: string) => Promise<void>;

/** What a webhook that does not answer costs the claim that triggered it. */
const ALERT_TIMEOUT_MS = 5000;

export function createWebhookAlerter(
  url: string,
  fetchImplementation: typeof fetch = fetch,
): Alerter {
  return async (message) => {
    const response = await fetchImplementation(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message, content: message }),
      // The alert is a side channel: a webhook that hangs must not hang a claim.
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
      redirect: "error",
    });
    if (!response.ok) {
      throw new Error(`The alert webhook answered ${response.status}`);
    }
  };
}

/** What a process without a webhook does: the log line is the alert. */
export const logOnlyAlerter: Alerter = async (message) => {
  console.error(`[pov] ALERT ${message}`);
};
