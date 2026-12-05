/**
 * The public origin the Playwright build is told to use. Shared by the config
 * (which sets `SITE_URL`) and the metadata checks, so the tests assert the
 * configured origin instead of following whatever link the app emitted.
 */
export const E2E_SITE_URL = "https://resume.test";
