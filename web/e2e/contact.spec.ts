import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

type ContactRequest = { name: string; email: string; reason: string; message: string };

/**
 * Stands in for `POST /api/contact`, so the tests never reach the email
 * provider. It records what the browser sent, waits a moment so the `sending`
 * state can be observed, and refuses an address ending in `.invalid` the way
 * the server answers a provider failure.
 */
async function mockContactApi(page: Page) {
  const requests: ContactRequest[] = [];
  await page.route("**/api/contact", async (route) => {
    const body = route.request().postDataJSON() as ContactRequest;
    requests.push(body);
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (body.email.endsWith(".invalid")) {
      await route.fulfill({ status: 502, json: { error: "error" } });
      return;
    }
    await route.fulfill({ status: 200, json: { ok: true } });
  });
  return requests;
}

function contact(page: Page) {
  return page.locator("section#contact");
}

async function fillForm(page: Page, email = "ada@example.test") {
  await page.getByLabel("Name", { exact: true }).fill("Ada Visitor");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Message", { exact: true }).fill("I would like to talk about the role.");
}

/** The first opaque background behind an element, so a transparent label still measures. */
async function contrastOf(page: Page, selector: string) {
  return page.evaluate((target) => {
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
    const ratio = (foreground: [number, number, number], background: [number, number, number]) => {
      const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
        (a, b) => b - a,
      ) as [number, number];
      return (lighter + 0.05) / (darker + 0.05);
    };

    const element = document.querySelector(target);
    if (!element) throw new Error(`missing ${target}`);

    const foreground = getComputedStyle(element).color;
    let node: Element | null = element;
    let background = "rgba(0, 0, 0, 0)";

    while (node) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
        background = color;
        break;
      }
      node = node.parentElement;
    }

    return ratio(parse(foreground), parse(background));
  }, selector);
}

test("renders the contact form from the message files", async ({ page }) => {
  const response = await page.goto("/en");
  expect(response?.status()).toBe(200);

  const section = contact(page);
  await expect(section).toHaveCount(1);
  await expect(section.getByRole("heading", { level: 2, name: "Contact" })).toBeVisible();
  await expect(section.locator(".sec-n")).toHaveText("06");
  await expect(section.locator(".contact-aside p").first()).toContainText(
    "Recruiter or potential client?",
  );
  await expect(section.locator(".contact-aside .hint")).toContainText("Prefer LinkedIn?");

  const link = section.getByRole("link", { name: "LinkedIn (opens in a new tab)" });
  await expect(link).toHaveAttribute("href", "https://www.linkedin.com/in/fgrignon");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  for (const label of ["Name", "Email", "Message"]) {
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  }

  const reason = section.getByRole("group", { name: "Reason" });
  await expect(reason).toBeVisible();
  await expect(section.locator("fieldset legend")).toHaveText("Reason");
  await expect(section.getByRole("radio")).toHaveCount(3);
  await expect(section.getByRole("radio", { name: "Job opportunity" })).toBeChecked();
  await expect(section.getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(section.getByText("All fields are required.")).toBeVisible();

  // Every required control says so, and the honeypot stays out of the form's reading.
  for (const label of ["Name", "Email", "Message"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute("required");
  }
  await expect(section.getByRole("textbox")).toHaveCount(3);

  const text = await section.textContent();
  expect(text).not.toMatch(EMAIL_PATTERN);
  expect(text).not.toMatch(PHONE_PATTERN);
  await expect(section.locator('a[href^="mailto:"]')).toHaveCount(0);
});

test("shows the copy's validation messages before sending anything", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  const section = contact(page);
  await section.getByRole("button", { name: "Send message" }).click();

  await expect(section.getByText("Please enter your name.")).toBeVisible();
  await expect(section.getByText("Please enter a valid email address.")).toBeVisible();
  await expect(section.getByText("Please write a short message.")).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(section.getByRole("button", { name: "Sending…" })).toHaveCount(0);

  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await section.getByRole("button", { name: "Send message" }).click();
  await expect(section.getByText("Please enter a valid email address.")).toBeVisible();
  await expect(section.getByText("Please enter your name.")).toBeVisible();
  await expect(section.getByText("Please write a short message.")).toBeVisible();

  // Editing a field clears only its own message.
  await page.getByLabel("Email", { exact: true }).fill("ada@example.test");
  await expect(section.getByText("Please enter a valid email address.")).toHaveCount(0);
  await expect(page.getByLabel("Email", { exact: true })).not.toHaveAttribute("aria-invalid");
  await expect(section.getByText("Please enter your name.")).toBeVisible();
});

test("goes from sending to success and starts another message", async ({ page }) => {
  const requests = await mockContactApi(page);
  await page.goto("/en");
  await waitForHydration(page);
  await fillForm(page);
  await page.getByLabel("Freelance project").check();

  const section = contact(page);
  await section.getByRole("button", { name: "Send message" }).click();

  const sending = section.getByRole("button", { name: "Sending…" });
  await expect(sending).toHaveAttribute("aria-disabled", "true");
  await expect(sending).toBeFocused();
  await expect(sending.locator(".spin")).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Email", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled();
  await expect(section.getByRole("radio").first()).toBeDisabled();

  // The spinner's arc follows the button text, not the accent background it sits on.
  const spinnerArc = await sending
    .locator(".spin")
    .evaluate((element) => getComputedStyle(element).borderTopColor);
  const buttonBackground = await sending.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(spinnerArc).not.toBe(buttonBackground);

  const panel = section.getByRole("status");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Message sent");
  await expect(panel).toContainText("Thanks! I’ll get back to you soon.");
  await expect(section.getByRole("button", { name: "Send message" })).toHaveCount(0);
  await expect(panel).toBeFocused();
  expect(requests).toEqual([
    {
      name: "Ada Visitor",
      email: "ada@example.test",
      reason: "freelance",
      message: "I would like to talk about the role.",
      honeypot: "",
    },
  ]);

  await panel.getByRole("button", { name: "Send another message" }).click();

  await expect(section.getByRole("status")).toHaveCount(0);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("");
  await expect(section.getByRole("radio", { name: "Job opportunity" })).toBeChecked();
});

test("keeps the form and its values when delivery fails, then recovers", async ({ page }) => {
  await mockContactApi(page);
  await page.goto("/en");
  await waitForHydration(page);
  await fillForm(page, "ada@example.invalid");
  await page.getByLabel("Other").check();

  const section = contact(page);
  await section.getByRole("button", { name: "Send message" }).click();

  const alert = section.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toBeFocused();
  await expect(alert).toContainText("Your message couldn’t be sent.");
  await expect(alert).toContainText("reach me on LinkedIn");
  await expect(section.getByLabel("Name", { exact: true })).toHaveValue("Ada Visitor");
  await expect(section.getByLabel("Email", { exact: true })).toHaveValue("ada@example.invalid");
  await expect(section.getByLabel("Other")).toBeChecked();
  await expect(section.getByRole("button", { name: "Send message" })).toBeEnabled();

  await page.getByLabel("Email", { exact: true }).fill("ada@example.test");
  await section.getByRole("button", { name: "Send message" }).click();
  await expect(section.getByRole("status")).toContainText("Message sent");
});

test("keeps the honeypot out of the tab order and the accessibility tree", async ({ page }) => {
  await page.goto("/en");

  const wrapper = contact(page).locator(".honeypot");
  await expect(wrapper).toHaveAttribute("aria-hidden", "true");
  await expect(wrapper.locator("input")).toHaveAttribute("tabindex", "-1");
  await expect(wrapper.locator("input")).toHaveAttribute("autocomplete", "off");
  await expect(wrapper.locator("input")).toHaveAttribute("name", "hp_check");
  await expect(wrapper.locator("label")).toHaveCount(0);

  // A visitor sees three textboxes: name, email and message.
  await expect(contact(page).getByRole("textbox")).toHaveCount(3);
});

test("gives every control a 44 px target", async ({ page }) => {
  await page.goto("/en");

  const section = contact(page);
  await expect(section).toBeVisible();

  const heights = await section
    .locator(".input, .reason label, .form button, .contact-aside a")
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));

  expect(heights.length).toBeGreaterThanOrEqual(8);
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
});

test("stacks the form on a phone and keeps both columns on desktop", async ({ page }) => {
  await page.goto("/en");

  const width = page.viewportSize()?.width ?? 1280;
  const expected = width <= 760 ? 1 : 2;

  const columns = (selector: string) =>
    contact(page)
      .locator(selector)
      .evaluate((element) => {
        const value = getComputedStyle(element).gridTemplateColumns;
        return value.split(" ").filter((part) => part !== "").length;
      });

  expect(await columns(".contact")).toBe(expected);
  expect(await columns(".field-row")).toBe(expected);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("types the contact command in the terminal personality", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  await setMode(page, "terminal");

  const section = contact(page);
  await section.scrollIntoViewIfNeeded();

  const heading = section.locator(".sec-h h2");
  await expect(heading.locator(".tcmd")).toBeVisible();
  await expect(heading.locator(".tcmd")).toHaveText("./contact --me");
  await expect(heading.locator(".d-only")).toBeHidden();
  await expect(section.locator(".contact-aside p").first()).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  await expect(section.locator(".input").first()).toHaveCSS("background-color", "rgb(15, 23, 18)");
});

test("keeps the form legible in both personalities", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  const section = contact(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await expect.poll(background).toBe("rgb(246, 244, 238)");
  await section.getByRole("button", { name: "Send message" }).click();

  const selectors = [".field > label", ".field > legend", ".hint", ".reason label", ".field-error"];
  for (const selector of selectors) {
    expect(await contrastOf(page, selector), `${selector} in default mode`).toBeGreaterThanOrEqual(
      4.5,
    );
  }

  await setMode(page, "terminal");
  await expect.poll(background).toBe("rgb(10, 15, 12)");
  await section.getByRole("button", { name: "Send message" }).click();

  for (const selector of selectors) {
    expect(await contrastOf(page, selector), `${selector} in terminal mode`).toBeGreaterThanOrEqual(
      4.5,
    );
  }
});

test("serves the French contact copy", async ({ page }) => {
  await page.goto("/fr");
  await waitForHydration(page);

  const section = contact(page);
  await expect(section.getByRole("group", { name: "Motif" })).toBeVisible();
  await expect(section.getByRole("radio", { name: "Mission freelance" })).toBeVisible();
  await expect(section.getByRole("button", { name: "Envoyer" })).toBeVisible();
  await expect(section.getByText("Tous les champs sont obligatoires.")).toBeVisible();

  await section.getByRole("button", { name: "Envoyer" }).click();
  await expect(section.getByText("Indiquez votre nom.")).toBeVisible();
  await expect(section.getByText("Indiquez une adresse e-mail valide.")).toBeVisible();
  await expect(section.getByText("Écrivez un court message.")).toBeVisible();
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the form in its final state without animating", async ({ page }) => {
    await mockContactApi(page);
    await page.goto("/en");
    await waitForHydration(page);

    const state = await page.evaluate(() => {
      const field = getComputedStyle(document.querySelector(".form .field") as HTMLElement);
      const aside = getComputedStyle(document.querySelector(".contact-aside") as HTMLElement);

      return {
        fieldAnimation: field.animationName,
        fieldOpacity: field.opacity,
        fieldTransform: field.transform,
        asideAnimation: aside.animationName,
        asideOpacity: aside.opacity,
      };
    });

    expect(state.fieldAnimation).toBe("none");
    expect(state.fieldOpacity).toBe("1");
    expect(state.fieldTransform).toBe("none");
    expect(state.asideAnimation).toBe("none");
    expect(state.asideOpacity).toBe("1");

    await fillForm(page);
    await contact(page).getByRole("button", { name: "Send message" }).click();
    await expect(contact(page).getByRole("status")).toBeVisible();

    const done = await page.locator(".done").evaluate((element) => {
      const style = getComputedStyle(element);
      return { animation: style.animationName, opacity: style.opacity };
    });
    expect(done.animation).toBe("none");
    expect(done.opacity).toBe("1");
  });
});
