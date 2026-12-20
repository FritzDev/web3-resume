import { LINKEDIN_URL } from "@/lib/links";

/** Every visible string in the footer, already translated. */
export type FooterCopy = {
  name: string;
  role: string;
  location: string;
  linkedin: string;
  newTab: string;
  privacyHeading: string;
  /** The short privacy note; the privacy policy page has the detail. */
  privacy: string;
  /** Accessible name of the two document links. */
  linksLabel: string;
  privacyLink: { label: string; href: string };
  legalLink: { label: string; href: string };
  copyright: string;
  legal: string;
};

/**
 * The footer is the same in both personalities: the LinkedIn action and the
 * short privacy note with its two document links, then the two legal lines. `legal` is the Reown notice the
 * community licence requires and must stay verbatim.
 */
export function SiteFooter({ copy }: { copy: FooterCopy }) {
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="ftr-in">
          <div>
            <p className="ftr-brand">{copy.name}</p>
            <p className="ftr-copy">
              {copy.role} · {copy.location}
            </p>
            <p className="ftr-link">
              <a
                className="ftr-linkedin"
                href={LINKEDIN_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {copy.linkedin} ↗<span className="sr-only"> {copy.newTab}</span>
              </a>
            </p>
          </div>
          <div>
            <h3 className="ftr-heading">{copy.privacyHeading}</h3>
            <p className="ftr-copy">{copy.privacy}</p>
            <nav className="ftr-docs" aria-label={copy.linksLabel}>
              <a className="ftr-doc-link" href={copy.privacyLink.href}>
                {copy.privacyLink.label}
              </a>
              <a className="ftr-doc-link" href={copy.legalLink.href}>
                {copy.legalLink.label}
              </a>
            </nav>
          </div>
        </div>
        <p className="ftr-legal">
          <span>{copy.copyright}</span>
          <span>{copy.legal}</span>
        </p>
      </div>
    </footer>
  );
}
