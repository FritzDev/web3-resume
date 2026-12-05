import { z } from "zod";

/**
 * The structured parts of the kit's content, validated at load time so the
 * sections can consume them with real types instead of `unknown`/JSON guesses.
 * Wording stays in `messages/<locale>.json`; nothing here rewrites it.
 */

const roleSchema = z.object({
  title: z.string().min(1),
  period: z.string(),
  bullets: z.array(z.string().min(1)).min(1),
});

const companySchema = z.object({
  company: z.string().min(1),
  meta: z.string().min(1),
  roles: z.array(roleSchema).min(1),
});

const expertiseGroupSchema = z.object({
  name: z.string().min(1),
  items: z.array(z.string().min(1)).min(1),
});

const pairSchema = z.object({
  a: z.string().min(1),
  b: z.string().min(1),
});

const navItemSchema = z.object({
  label: z.string().min(1),
  href: z.string().startsWith("#"),
  terminalPath: z.string().startsWith("./"),
});

const githubSchema = z.object({
  username: z.string().min(1),
  sampleLanguages: z.array(z.object({ name: z.string().min(1), pct: z.string().min(1) })),
  repositories: z.array(
    z.object({
      name: z.string().min(1),
      language: z.string().min(1),
      placeholderName: z.boolean(),
      url: z.url(),
    }),
  ),
});

export const resumeContentSchema = z.object({
  nav: z.array(navItemSchema),
  experience: z.array(companySchema),
  expertise: z.array(expertiseGroupSchema),
  education: z.array(pairSchema),
  languages: z.array(pairSchema),
  interests: z.array(pairSchema),
  proofOfVisitFacts: z.array(pairSchema),
  proofOfVisit: z.record(z.string(), z.string()),
  github: githubSchema,
  contactReasons: z.array(z.enum(["job", "freelance", "other"])),
  bootLines: z.array(z.string().min(1)),
});

export type ResumeContent = z.infer<typeof resumeContentSchema>;
export type NavItem = z.infer<typeof navItemSchema>;
export type ExpertiseGroup = z.infer<typeof expertiseGroupSchema>;
export type Pair = z.infer<typeof pairSchema>;
export type ContactReason = z.infer<typeof resumeContentSchema>["contactReasons"][number];
