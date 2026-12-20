import { DocumentPage, documentMetadata } from "@/components/legal-page";

export const generateMetadata = () => documentMetadata("privacy");

export default function PrivacyPage() {
  return <DocumentPage kind="privacy" />;
}
