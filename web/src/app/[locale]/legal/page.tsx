import { DocumentPage, documentMetadata } from "@/components/legal-page";

export const generateMetadata = () => documentMetadata("legalNotice");

export default function LegalNoticePage() {
  return <DocumentPage kind="legalNotice" />;
}
