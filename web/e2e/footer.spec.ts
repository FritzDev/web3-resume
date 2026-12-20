import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const LEGAL = "Portions © 2025 Reown, Inc. All Rights Reserved";
const LINKEDIN_URL = "https://www.linkedin.com/in/fgrignon";
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

const COPY = {
  en: {
    role: "Backend & Blockchain Engineer",
    privacyHeading: "Privacy",
    privacy:
      "No analytics and no tracking cookies. Connecting a wallet sets functional cookies that end when you close the browser. Claiming Proof of Visit records your address on-chain, where it is public. Messages from the contact form are used only to reply to you.",
    privacyLink: "Privacy policy",
    legalLink: "Legal notice",
  },
  fr: {
    role: "Ingénieur Backend & Blockchain",
    privacyHeading: "Confidentialité",
    privacy:
      "Aucun outil d’analyse ni cookie de suivi. Connecter un wallet crée des cookies fonctionnels, qui prennent fin à la fermeture du navigateur. Réclamer Proof of Visit inscrit votre adresse on-chain, où elle est publique. Les messages du formulaire de contact servent uniquement à vous répondre.",
    privacyLink: "Politique de confidentialité",
    legalLink: "Mentions légales",
  },
} as const;

for (const locale of ["en", "fr"] as const) {
  test(`shows the footer copy and LinkedIn action (${locale})`, async ({ page }) => {
    const response = await page.goto(`/${locale}`);
    expect(response?.status()).toBe(200);

    const footer = page.locator("footer.ftr");
    const copy = COPY[locale];

    await expect(footer).toBeVisible();
    await expect(footer.locator(".ftr-brand")).toHaveText("François Grignon");
    await expect(footer).toContainText(`${copy.role} · France`);
    await expect(
      footer.getByRole("heading", { level: 3, name: copy.privacyHeading }),
    ).toBeVisible();
    await expect(footer.getByText(copy.privacy)).toBeVisible();
    await expect(footer.getByText(LEGAL, { exact: true })).toBeVisible();
    await expect(footer.getByText("© 2026 François Grignon", { exact: true })).toBeVisible();

    const linkedin = footer.getByRole("link", { name: /LinkedIn/ });
    await expect(linkedin).toHaveAttribute("href", LINKEDIN_URL);
    await expect(linkedin).toHaveAttribute("target", "_blank");
    await expect(linkedin).toHaveAttribute("rel", "noopener noreferrer");

    const box = await linkedin.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

    // The note leads to the two documents, each a 44 px target.
    for (const [name, path] of [
      [copy.privacyLink, "privacy"],
      [copy.legalLink, "legal"],
    ] as const) {
      const link = footer.getByRole("link", { name });
      await expect(link).toHaveAttribute("href", `/${locale}/${path}`);
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    const text = (await footer.textContent()) ?? "";
    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(PHONE_PATTERN);
  });
}

test("stacks the footer into one column on a phone and keeps two on desktop", async ({ page }) => {
  await page.goto("/en");

  const columns = await page.locator(".ftr-in").evaluate((element) => {
    return getComputedStyle(element).gridTemplateColumns.split(" ").filter(Boolean).length;
  });

  expect(columns).toBe((page.viewportSize()?.width ?? 1280) <= 760 ? 1 : 2);
});

test.describe("both personalities", () => {
  test.use({ reducedMotion: "reduce" });

  test("keeps the Reown notice and the privacy note visible in default and terminal", async ({
    page,
  }) => {
    await page.goto("/en");
    await waitForHydration(page);

    const footer = page.locator("footer.ftr");
    const colors = () =>
      footer.evaluate((element) => ({
        text: getComputedStyle(element).color,
        background: getComputedStyle(document.body).backgroundColor,
      }));

    for (const mode of ["default", "terminal"] as const) {
      await page.locator("html").evaluate((element, value) => {
        element.setAttribute("data-mode", value);
      }, mode);

      await expect(footer).toBeVisible();
      await expect(footer.getByText(LEGAL, { exact: true })).toBeVisible();
      await expect(
        footer.getByRole("heading", { level: 3, name: COPY.en.privacyHeading }),
      ).toBeVisible();
      await expect(footer.getByText(COPY.en.privacy)).toBeVisible();

      // The inherited muted token changes with the personality, not a hard-coded colour.
      await expect.poll(colors, { message: `footer colour in ${mode}` }).toEqual({
        text: mode === "default" ? "rgb(95, 102, 95)" : "rgb(132, 153, 139)",
        background: mode === "default" ? "rgb(246, 244, 238)" : "rgb(10, 15, 12)",
      });

      const ratios = await footer.evaluate((element) => {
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
        const ratio = (foreground: string, background: string): number => {
          const [lighter, darker] = [
            luminance(parse(foreground)),
            luminance(parse(background)),
          ].sort((a, b) => b - a) as [number, number];
          return (lighter + 0.05) / (darker + 0.05);
        };

        const background = getComputedStyle(document.body).backgroundColor;
        const color = (selector: string) =>
          getComputedStyle(element.querySelector(selector) as HTMLElement).color;

        return {
          note: ratio(getComputedStyle(element).color, background),
          link: ratio(color(".ftr-linkedin"), background),
          heading: ratio(color(".ftr-heading"), background),
        };
      });

      for (const ratio of Object.values(ratios)) {
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
