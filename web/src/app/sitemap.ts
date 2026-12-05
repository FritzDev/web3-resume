import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/env";
import { buildSitemap } from "@/lib/seo";

/** `/sitemap.xml`: the home page in each locale, with hreflang alternates. */
export default function sitemap(): MetadataRoute.Sitemap {
  return buildSitemap(getSiteUrl());
}
