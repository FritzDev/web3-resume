import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PovStatesGallery } from "@/components/pov-states-gallery";
import { getServerEnv } from "@/lib/env";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * True in `next dev`, and in the Playwright build, which sets
 * `POV_STATES_PAGE=1`. A normal production build has no such page: the claim
 * card only ships in the Proof of Visit section.
 */
function statesPageEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || getServerEnv().POV_STATES_PAGE === "1";
}

export const dynamic = "force-dynamic";

export default function PovStatesPage() {
  if (!statesPageEnabled()) {
    notFound();
  }

  return <PovStatesGallery />;
}
