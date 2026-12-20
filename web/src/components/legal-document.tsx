/** One row of a definition list: who publishes the site, who hosts it. */
export type LegalField = {
  label: string;
  value: string;
  /** Makes the value a link. `external` opens it in a new tab. */
  href?: string;
  external?: boolean;
};

export type LegalSection = {
  id: string;
  title: string;
  paragraphs?: string[];
  items?: string[];
  fields?: LegalField[];
  link?: { label: string; href: string };
};

/** Every visible string of a document page, already translated. */
export type LegalDocumentCopy = {
  title: string;
  /** Terminal personality's heading, e.g. `cat ~/privacy.md`. */
  command: string;
  lede: string;
  updatedLabel: string;
  updated: string;
  newTab: string;
  back: { label: string; href: string };
  sections: LegalSection[];
};

/**
 * The page shared by the privacy policy and the legal notice: a title, a short
 * lede and a list of titled sections. Plain text in both personalities (CSS
 * switches the heading to a command), with no animation, so reduced motion
 * needs nothing special.
 */
export function LegalDocument({ copy }: { copy: LegalDocumentCopy }) {
  return (
    <main id="main" tabIndex={-1}>
      <article className="doc wrap" aria-labelledby="doc-title">
        <p className="doc-back">
          <a className="doc-link doc-link-block" href={copy.back.href}>
            <span aria-hidden="true">←</span>
            {copy.back.label}
          </a>
        </p>

        <h1 id="doc-title" className="doc-title">
          <span className="d-only">{copy.title}</span>
          <span className="t-only">
            <span className="doc-prompt" aria-hidden="true">
              $
            </span>{" "}
            {copy.command}
          </span>
        </h1>
        <p className="doc-meta">
          {copy.updatedLabel}: {copy.updated}
        </p>
        <p className="doc-lede">{copy.lede}</p>

        <div className="doc-body">
          {copy.sections.map((section) => (
            <section key={section.id} className="doc-sec" aria-labelledby={`doc-${section.id}`}>
              <h2 id={`doc-${section.id}`} className="doc-sec-title">
                {section.title}
              </h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph} className="doc-text">
                  {paragraph}
                </p>
              ))}
              {section.items ? (
                <ul className="doc-list">
                  {section.items.map((item) => (
                    <li key={item} className="doc-list-item">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.fields ? (
                <dl className="doc-fields">
                  {section.fields.map((field) => (
                    <div key={field.label} className="doc-field">
                      <dt className="doc-field-label">{field.label}</dt>
                      <dd className="doc-field-value">
                        {field.href ? (
                          <a
                            className="doc-link"
                            href={field.href}
                            {...(field.external
                              ? { target: "_blank", rel: "noopener noreferrer" }
                              : {})}
                          >
                            {field.value}
                            {field.external ? (
                              <span className="sr-only"> {copy.newTab}</span>
                            ) : null}
                          </a>
                        ) : (
                          field.value
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {section.link ? (
                <p className="doc-text">
                  <a className="doc-link doc-link-block" href={section.link.href}>
                    {section.link.label}
                  </a>
                </p>
              ) : null}
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
