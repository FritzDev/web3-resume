import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // Pages only: skip API routes, Next internals and real static files (known asset extensions).
  // Anything else with a dot, such as /foo.bar, is a page path: it gets locale negotiation and
  // the localized 404 instead of the framework's unlocalized error shell.
  matcher:
    "/((?!api|trpc|_next|_vercel|.*\\.(?:avif|css|gif|ico|jpe?g|js|mjs|map|json|mp4|otf|pdf|png|svg|ttf|txt|webmanifest|webp|woff2?|xml)$).*)",
};
