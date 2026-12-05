import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HeaderStatesGallery } from "@/components/header-states-gallery";
import { parsePovStatesPageFlag } from "@/lib/env";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * True in `next dev`, and in the Playwright build, which sets
 * `POV_STATES_PAGE=1`. A normal production build has no such page.
 */
function statesPageEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || parsePovStatesPageFlag();
}

export const dynamic = "force-dynamic";

export default function HeaderStatesPage() {
  if (!statesPageEnabled()) {
    notFound();
  }

  return <HeaderStatesGallery />;
}
