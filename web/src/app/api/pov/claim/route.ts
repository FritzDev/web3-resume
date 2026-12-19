import { getPovDeps } from "@/lib/pov/deps";
import { handleClaim } from "@/lib/pov/handlers";

// Per-request, per-visitor answers: nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleClaim(request, getPovDeps);
}
