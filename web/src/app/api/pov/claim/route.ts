import { getPovDeps } from "@/lib/pov/deps";
import { handleClaim } from "@/lib/pov/handlers";

// Per-request, per-visitor answers: nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";
// A claim may wait its turn in the relayer's queue and then send: well past the
// default. The bot check, the chain reads and the relayer's worst case must add
// up under it; a test checks the sum.
export const maxDuration = 90;

export function POST(request: Request): Promise<Response> {
  return handleClaim(request, getPovDeps);
}
