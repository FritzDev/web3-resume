/**
 * The visitor's IP address as the hosting platform reports it.
 *
 * Vercel sets `x-real-ip` on every request it proxies and removes any inbound
 * copy of that header, so on Vercel — and only there — it is trustworthy.
 * Every request header is attacker-controlled everywhere else (local dev,
 * tests, a self-hosted build), so none is read there: the caller buckets the
 * visitor as unknown instead of being handed a per-visitor limit the visitor
 * chose themselves.
 */
export function clientIpFrom(
  headers: Headers,
  onVercel: boolean = process.env.VERCEL === "1",
): string | null {
  if (!onVercel) {
    return null;
  }
  const value = (headers.get("x-real-ip") ?? "").trim();
  return isIpLiteral(value) ? value : null;
}

/**
 * Quota identifier for the claim requests of one IP address. `null` (no
 * platform-set IP) becomes the shared `unknown` bucket rather than a
 * per-visitor one.
 */
export function claimIpKey(ip: string | null): string {
  return `claim-ip:${ip ?? "unknown"}`;
}

/** Recognizes an IPv4 or IPv6 literal; anything else degrades to "unknown". */
function isIpLiteral(value: string): boolean {
  return isIpv4(value) || isIpv6(value);
}

function isIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) {
    return false;
  }
  return parts.every((part) => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
}

/**
 * A pragmatic IPv6 literal check: hex groups separated by colons, at most one
 * `::`, an optional IPv4 tail. Not a full validator: its only job is to
 * recognize the address the platform hands over and to degrade anything else
 * to "unknown" instead of using a crafted value as a rate-limit bucket.
 */
function isIpv6(value: string): boolean {
  if (value.length < 2 || value.length > 45 || !/^[0-9a-fA-F:.]+$/.test(value)) {
    return false;
  }
  const parts = value.split("::");
  if (parts.length > 2) {
    return false;
  }
  const [head = "", tail = ""] = parts;
  if (parts.length === 2 && head === "" && tail === "") {
    return false;
  }
  return groupsAreValid(head) && groupsAreValid(tail);
}

function groupsAreValid(part: string): boolean {
  if (part === "") {
    return true;
  }
  const groups = part.split(":");
  return groups.every((group, index) => {
    if (index === groups.length - 1 && group.includes(".")) {
      return isIpv4(group);
    }
    return /^[0-9a-fA-F]{1,4}$/.test(group);
  });
}
