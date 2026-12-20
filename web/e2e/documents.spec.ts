import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { EMAIL_PATTERN, findPhoneNumber } from "../src/lib/pii";
import { waitForHydration } from "./helpers";

const LEGAL = "Portions © 2025 Reown, Inc. All Rights Reserved";
const MODES = ["default", "terminal"] as const;

const DOCUMENTS = {
  en: {
    privacy: {
      path: "/en/privacy",
      title: "Privacy policy",
      command: "cat ~/privacy.md",
      sections: [
        "In short",
        "Who is responsible",
        "Contact form",
        "Wallet and Proof of Visit",
        "IP address and rate limits",
        "Bot check",
        "Hosting",
        "Cookies and local storage",
        "Other sites",
        "Your rights",
      ],
    },
    legal: {
      path: "/en/legal",
      title: "Legal notice",
      command: "cat ~/legal-notice.md",
      sections: [
        "Publisher",
        "Host",
        "Intellectual property",
        "Liability",
        "Personal data",
        "Applicable law",
      ],
    },
    back: "Back to the resume",
  },
  fr: {
    privacy: {
      path: "/fr/privacy",
      title: "Politique de confidentialité",
      command: "cat ~/confidentialite.md",
      sections: [
        "En bref",
        "Responsable du traitement",
        "Formulaire de contact",
        "Wallet et Proof of Visit",
        "Adresse IP et limites de débit",
        "Contrôle anti-robot",
        "Hébergement",
        "Cookies et stockage local",
        "Autres sites",
        "Vos droits",
      ],
    },
    legal: {
      path: "/fr/legal",
      title: "Mentions légales",
      command: "cat ~/mentions-legales.md",
      sections: [
        "Éditeur",
        "Hébergeur",
        "Propriété intellectuelle",
        "Responsabilité",
        "Données personnelles",
        "Droit applicable",
      ],
    },
    back: "Retour au CV",
  },
} as const;

async function setMode(page: Page, mode: (typeof MODES)[number]) {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

/** WCAG contrast of each selector's text against the page background. */
async function contrastRatios(page: Page, selectors: readonly string[]) {
  return page.evaluate((targets) => {
    const parse = (color: string): [number, number, number] => {
      const parts = color.match(/[\d.]+/g);
      if (!parts || parts.length < 3) throw new Error(`Cannot parse ${color}`);
      return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
    };
    const luminance = ([red, green, blue]: [number, number, number]): number => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
    };
    const background = parse(getComputedStyle(document.body).backgroundColor);

    return targets.map((selector) => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) return { selector, ratio: 0 };
      const [lighter, darker] = [
        luminance(parse(getComputedStyle(element).color)),
        luminance(background),
      ].sort((a, b) => b - a) as [number, number];
      return { selector, ratio: (lighter + 0.05) / (darker + 0.05) };
    });
  }, selectors);
}

for (const locale of ["en", "fr"] as const) {
  for (const kind of ["privacy", "legal"] as const) {
    const document = DOCUMENTS[locale][kind];

    test.describe(`${document.path}`, () => {
      test("renders the copy, the header and the footer", async ({ page }) => {
        const response = await page.goto(document.path);
        expect(response?.status()).toBe(200);

        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page).toHaveTitle(new RegExp(document.title));
        await expect(
          page.getByRole("heading", { level: 1, name: new RegExp(document.title) }),
        ).toBeVisible();

        for (const title of document.sections) {
          await expect(
            page.getByRole("heading", { level: 2, name: title, exact: true }),
          ).toBeVisible();
        }

        // The header's section links lead back to the resume, not to dead anchors.
        const nav = page.locator(".nav a");
        await expect(nav.first()).toHaveAttribute("href", `/${locale}#experience`);
        await expect(page.locator(".brand")).toHaveAttribute("href", `/${locale}#top`);

        const back = page.getByRole("link", { name: DOCUMENTS[locale].back });
        await expect(back).toHaveAttribute("href", `/${locale}`);
        expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

        const footer = page.locator("footer.ftr");
        await expect(footer.getByText(LEGAL, { exact: true })).toBeVisible();
        await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
          "href",
          new RegExp(`${document.path}$`),
        );
      });

      test("keeps the same content in both personalities and fits the viewport", async ({
        page,
      }) => {
        await page.goto(document.path);
        await waitForHydration(page);

        for (const mode of MODES) {
          await setMode(page, mode);

          const heading = page.getByRole("heading", { level: 1 });
          await expect(heading).toBeVisible();
          if (mode === "default") {
            await expect(heading.locator(".d-only")).toBeVisible();
            await expect(heading.locator(".t-only")).toBeHidden();
          } else {
            await expect(heading.locator(".t-only")).toContainText(document.command);
            await expect(heading.locator(".d-only")).toBeHidden();
          }

          for (const title of document.sections) {
            await expect(
              page.getByRole("heading", { level: 2, name: title, exact: true }),
            ).toBeVisible();
          }

          const overflow = await page.evaluate(
            () => window.document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(overflow, `horizontal overflow in ${mode}`).toBeLessThanOrEqual(0);
        }
      });

      test("meets 4.5:1 contrast and 44 px targets in both personalities", async ({ page }) => {
        await page.goto(document.path);
        await waitForHydration(page);

        for (const mode of MODES) {
          await setMode(page, mode);

          const selectors = [
            ".doc-text",
            ".doc-meta",
            ".doc-lede",
            ".doc-sec-title",
            ".doc-link",
            ".doc-field-label",
            ".doc-field-value",
            ".ftr-doc-link",
            ".ftr-copy",
          ];
          const present = await page.evaluate(
            (all) => all.filter((selector) => window.document.querySelector(selector)),
            selectors,
          );
          for (const { selector, ratio } of await contrastRatios(page, present)) {
            expect(ratio, `${selector} in ${mode}`).toBeGreaterThanOrEqual(4.5);
          }

          for (const link of await page
            .locator(".doc-link-block, .ftr-doc-link, .doc-field-value > a")
            .all()) {
            expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
          }
        }
      });

      for (const mode of MODES) {
        test(`has no serious or critical axe violations (${mode})`, async ({ page }) => {
          await page.goto(document.path);
          await waitForHydration(page);
          await setMode(page, mode);

          const results = await new AxeBuilder({ page }).analyze();
          const serious = results.violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(" ")).join(", ")}`);

          expect(serious).toEqual([]);
        });
      }

      test.describe("reduced motion", () => {
        test.use({ reducedMotion: "reduce" });

        test("shows the final state with nothing animating", async ({ page }) => {
          await page.goto(document.path);
          await waitForHydration(page);

          for (const mode of MODES) {
            await setMode(page, mode);

            const running = await page.evaluate(() =>
              Array.from(window.document.querySelectorAll(".doc, .doc *")).flatMap((element) =>
                element.getAnimations().map(() => element.className),
              ),
            );
            expect(running, `animations in ${mode}`).toEqual([]);

            for (const title of document.sections) {
              await expect(
                page.getByRole("heading", { level: 2, name: title, exact: true }),
              ).toBeVisible();
            }
          }
        });
      });

      test("renders no email address, phone number or mailto/tel link", async ({ page }) => {
        await page.goto(document.path);

        const content = await page.evaluate(() => {
          const body = window.document.body.cloneNode(true) as HTMLElement;
          for (const script of body.querySelectorAll("script, style, noscript")) script.remove();
          return {
            text: body.textContent ?? "",
            links: window.document.querySelectorAll('a[href^="mailto:"], a[href^="tel:"]').length,
          };
        });

        expect(content.text).not.toMatch(EMAIL_PATTERN);
        expect(findPhoneNumber(content.text)).toBeNull();
        expect(content.links).toBe(0);
      });
    });
  }

  test(`the footer of ${locale} leads to both documents and back`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const footer = page.locator("footer.ftr");

    await footer.getByRole("link", { name: DOCUMENTS[locale].privacy.title }).click();
    await expect(page).toHaveURL(new RegExp(`${DOCUMENTS[locale].privacy.path}$`));

    await page
      .locator("footer.ftr")
      .getByRole("link", { name: DOCUMENTS[locale].legal.title })
      .click();
    await expect(page).toHaveURL(new RegExp(`${DOCUMENTS[locale].legal.path}$`));

    await page.getByRole("link", { name: DOCUMENTS[locale].back }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
  });

  test(`the privacy policy of ${locale} names what the site really does`, async ({ page }) => {
    await page.goto(DOCUMENTS[locale].privacy.path);
    const text = (await page.locator(".doc").textContent()) ?? "";

    for (const fact of [
      "Resend",
      "Upstash",
      "Turnstile",
      "Vercel",
      "wagmi.store",
      "Reown",
      "CNIL",
    ]) {
      expect(text, fact).toContain(fact);
    }
  });

  test(`the legal notice of ${locale} lists the publisher, the host and the registration numbers`, async ({
    page,
  }) => {
    await page.goto(DOCUMENTS[locale].legal.path);
    const notice = page.locator(".doc");

    await expect(notice).toContainText("François Grignon");
    await expect(notice).toContainText("Vercel Inc.");
    // The e2e server sets fake registration numbers: each shows as its own row.
    await expect(notice).toContainText("12345678900012");
    await expect(notice).toContainText("FRAB123456789");

    const contact = notice.getByRole("link", { name: /contact|formulaire/i }).first();
    await expect(contact).toHaveAttribute("href", `/${locale}#contact`);

    const host = notice.getByRole("link", { name: /vercel\.com/ });
    await expect(host).toHaveAttribute("href", "https://vercel.com");
    await expect(host).toHaveAttribute("target", "_blank");
    await expect(host).toHaveAttribute("rel", "noopener noreferrer");

    // The privacy policy never prints them.
    await page.goto(DOCUMENTS[locale].privacy.path);
    await expect(page.locator(".doc")).not.toContainText("12345678900012");
  });
}

test("the sitemap lists both documents in both languages", async ({ request }) => {
  const body = await (await request.get("/sitemap.xml")).text();

  for (const path of ["/en/privacy", "/fr/privacy", "/en/legal", "/fr/legal"]) {
    expect(body).toContain(`${path}</loc>`);
  }
});

test("the cookie claims of the privacy policy match the cookies a wallet connection sets", async ({
  page,
  context,
}) => {
  // The page only describes `wagmi.store`, the recent wallet's name and the
  // disconnect marker. Anything else set by connecting is a gap in the policy.
  // Only this site's cookies: a third party's own domain is its policy's business.
  const names = async () =>
    (await context.cookies())
      .filter((cookie) => cookie.domain === "127.0.0.1")
      .map((cookie) => cookie.name)
      .sort();

  await page.goto("/en");
  await waitForHydration(page);
  expect(await names()).toEqual([]);

  await page.waitForFunction(() => window.__povE2E !== undefined, null, { timeout: 15_000 });
  await page.evaluate(async () => {
    await window.__povE2E?.connect();
  });
  await expect.poll(names).toContain("wagmi.store");
  for (const name of await names()) {
    expect(name, "a cookie the policy does not describe").toMatch(
      /^wagmi\.(store|recentConnectorId|.+\.disconnected)$/,
    );
  }

  await page.evaluate(async () => {
    await window.__povE2E?.disconnect();
  });
  await expect.poll(names).not.toContain("wagmi.store");
  for (const name of await names()) {
    expect(name).toMatch(/^wagmi\.(recentConnectorId|.+\.disconnected)$/);
  }

  await page.goto("/en/privacy");
  const text = (await page.locator(".doc").textContent()) ?? "";
  expect(text).toContain("wagmi.store");
  expect(text).toContain("a marker that you disconnected");
});

test("the privacy summary names the cookie that carries the address", async ({ page }) => {
  await page.goto("/en/privacy");
  const en = (await page.locator("#doc-summary ~ ul").first().textContent()) ?? "";
  expect(en).not.toMatch(/leaves your browser for the server only if/i);
  expect(en).toContain("goes to the server with each request");
  expect(en).toContain("contacts Reown, the provider");

  await page.goto("/fr/privacy");
  const fr = (await page.locator("#doc-summary ~ ul").first().textContent()) ?? "";
  expect(fr).not.toMatch(/que si vous réclamez Proof of Visit, et elle/i);
  expect(fr).toContain("part vers le serveur à chaque requête");
  expect(fr).toContain("contacte Reown, le fournisseur");
});

test("a plain visit contacts only the third parties the privacy policy names", async ({
  page,
  context,
}) => {
  // The wallet library starts on every page, so its providers see every visitor.
  // The policy names them; a new third party on a plain visit must be named there first.
  const hosts = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1") {
      hosts.add(url.hostname);
    }
  });

  await page.goto("/en");
  await waitForHydration(page);
  await page.waitForFunction(() => window.__povE2E !== undefined, null, { timeout: 15_000 });
  await page.waitForTimeout(3000);

  const unnamed = [...hosts].filter(
    (host) => !/(^|\.)(web3modal\.org|walletconnect\.(org|com)|reown\.com)$/.test(host),
  );
  expect(unnamed, "a host the policy does not name").toEqual([]);
  // The policy says no cookie, the site's or a provider's, exists before a wallet is connected.
  expect(await context.cookies(), "a cookie on a plain visit").toEqual([]);

  await page.goto("/en/privacy");
  const text = (await page.locator(".doc").textContent()) ?? "";
  expect(text).toContain("api.web3modal.org");
  expect(text).not.toContain("cca-lite.coinbase.com");
});
