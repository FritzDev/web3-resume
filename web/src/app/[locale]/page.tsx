import { getTranslations } from "next-intl/server";

const REPOSITORY_URL = "https://github.com/FritzDev/web3-resume";

export default async function HomePage() {
  const [t, site, ui] = await Promise.all([
    getTranslations("site.placeholder"),
    getTranslations("site"),
    getTranslations("ui"),
  ]);

  return (
    <div className="placeholder">
      <main className="placeholder-card">
        <p className="placeholder-eyebrow">{site("name")}</p>
        <h1 className="placeholder-title">{t("title")}</h1>
        <p className="placeholder-role">{ui("title")}</p>
        <p className="placeholder-lead">{t("lead")}</p>
        <a className="btn btn-primary" href={REPOSITORY_URL} rel="noreferrer">
          {t("link")}
        </a>
      </main>
      <footer className="placeholder-footer">
        <p>{site("name")}</p>
        <p>{site("legal")}</p>
      </footer>
    </div>
  );
}
