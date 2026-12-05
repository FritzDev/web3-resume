import { LINKEDIN_URL } from "@/lib/links";

/** Every visible string in the footer, already translated. */
export type FooterCopy = {
  name: string;
  role: string;
  location: string;
  linkedin: string;
  newTab: string;
  privacyHeading: string;
  /** Draft privacy note from the kit; the site's real data handling is confirmed before launch. */
  privacy: string;
  copyright: string;
  legal: string;
};

/**
 * The footer is the same in both personalities: the LinkedIn action and the
 * draft privacy note, then the two legal lines. `legal` is the Reown notice the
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
