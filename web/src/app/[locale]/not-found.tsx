import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFoundPage() {
  const t = useTranslations("site.notFound");

  return (
    <div className="placeholder">
      <main id="main" className="placeholder-card" tabIndex={-1}>
        <p className="placeholder-eyebrow">{t("code")}</p>
        <h1 className="placeholder-title">{t("title")}</h1>
        <p className="placeholder-lead">{t("lead")}</p>
        <Link className="btn btn-primary" href="/">
          {t("back")}
        </Link>
      </main>
    </div>
  );
}
