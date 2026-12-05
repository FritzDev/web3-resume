import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/env";
import { buildRobots } from "@/lib/seo";

/** `/robots.txt`: the site is public and points crawlers at the sitemap. */
export default function robots(): MetadataRoute.Robots {
  return buildRobots(getSiteUrl());
}
