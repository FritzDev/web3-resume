import { getContactDeps } from "@/lib/contact-server/deps";
import { handleContact } from "@/lib/contact-server/handler";

// Per-request, per-visitor answers: nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";
// One call to the email provider, which has its own 8 s timeout.
export const maxDuration = 15;

export function POST(request: Request): Promise<Response> {
  return handleContact(request, getContactDeps);
}
