// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import { getResumeContent } from "@/content";
import { DEFAULT_POV_CHAIN_ID, POV_CHAINS } from "@/lib/chains";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import siteEn from "../../messages/site/en.json";
import siteFr from "../../messages/site/fr.json";
import { ProofOfVisitSection } from "./proof-of-visit-section";

const COPY = {
  number: "05",
  title: "Section title",
  command: "cd ~/section",
  lede: "Section lede sentinel",
  artNote: "Artwork note sentinel",
};

function renderSection(locale: "en" | "fr" = "en") {
  const messages = locale === "en" ? { site: siteEn, ui: en.ui } : { site: siteFr, ui: fr.ui };
  const content = getResumeContent(locale);

  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ProofOfVisitSection
        {...COPY}
        facts={content.proofOfVisitFacts}
        chains={POV_CHAINS}
        defaultChainId={DEFAULT_POV_CHAIN_ID}
      />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("ProofOfVisitSection", () => {
  it("renders the section, its heading and both personalities' commands", () => {
    const { container } = renderSection();
    const section = container.querySelector("section#proof-of-visit");
    const heading = container.querySelector("#h-pov");

    expect(section).not.toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe("h-pov");
    expect(heading?.textContent).toContain(COPY.title);
    expect(heading?.textContent).toContain(COPY.command);
    expect(container.querySelector(".sec-n")?.textContent).toBe(COPY.number);
    expect(container.textContent).toContain(COPY.lede);
    expect(container.textContent).toContain(COPY.artNote);
  });

  it("renders the kit's facts and a decorative artwork", () => {
    const { container } = renderSection("en");
    const facts = Array.from(container.querySelectorAll(".pov-facts li"));
    const artwork = container.querySelector(".pov-art img");

    expect(facts).toHaveLength(4);
    expect(facts[0]?.textContent).toContain("Free");

    // The caption beside it says what it is, so the repeated image stays decorative.
    expect(artwork?.getAttribute("alt")).toBe("");
  });

  it("renders the disconnected claim card with the offered chains named", () => {
    const { container } = renderSection("en");
    const card = container.querySelector(".claim");

    expect(card?.getAttribute("aria-live")).toBe("polite");
    expect(card?.getAttribute("data-state")).toBe("disconnected");
    expect(container.textContent).toContain("Connect a wallet to claim");
    expect(container.textContent).toContain(
      "Connecting only reads your address. You choose Chiliz Chain or Base after that.",
    );
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeTruthy();
    // The selector only appears once a wallet can pick a chain.
    expect(container.querySelector(".seg")).toBeNull();
  });

  it("takes the French card copy from its message file", () => {
    const { container } = renderSection("fr");

    expect(container.textContent).toContain("Connectez un wallet pour réclamer");
    expect(container.textContent).toContain(
      "La connexion lit uniquement votre adresse. Vous choisissez ensuite Chiliz Chain ou Base.",
    );
    expect(screen.getByRole("button", { name: "Connecter un wallet" })).toBeTruthy();
  });

  it("leaves the connect button safe to click before wallets are wired", () => {
    renderSection();
    const button = screen.getByRole("button", { name: "Connect wallet" });

    expect(() => fireEvent.click(button)).not.toThrow();
  });

  it("disables the card's connect button and says why while the wallet is unavailable", () => {
    renderSection();
    const button = screen.getByRole("button", { name: "Connect wallet" });

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("title")).toContain("Wallet connection is unavailable");
  });

  it("renders no email address or phone number", () => {
    const { container } = renderSection("fr");
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(text).not.toMatch(/(?:\+?\d[\s().-]?){9,}\d/);
  });
});
