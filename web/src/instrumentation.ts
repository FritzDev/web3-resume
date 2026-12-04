/**
 * Runs once when the Next.js server starts (dev or production, never in the
 * browser). Invalid environment configuration stops the server here, before
 * any request is served.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getServerEnv } = await import("./lib/env");
    getServerEnv();
  }
}
