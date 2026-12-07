import { defineRouting } from "next-intl/routing";

/**
 * One place for every locale the site supports. Adding a language here (and a
 * `messages/<locale>.json` pair) is all the routing needs.
 */
export const routing = defineRouting({
  locales: ["en", "fr"],
  defaultLocale: "en",
  localePrefix: "always",
  // The kit's privacy note promises no analytics or tracking cookies. Locale
  // negotiation uses Accept-Language only.
  localeCookie: false,
});

export type Locale = (typeof routing.locales)[number];
