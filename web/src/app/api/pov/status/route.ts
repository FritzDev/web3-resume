import { getPovDeps } from "@/lib/pov/deps";
import { handleStatus } from "@/lib/pov/handlers";

// Per-request answers about one transaction: nothing here may be cached.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleStatus(request, getPovDeps);
}
