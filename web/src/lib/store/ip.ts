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
 * Quota identifier for the claim requests of one network. An IPv6 visitor
 * usually holds a whole /64 (a home or cloud connection), so addresses of
 * one /64 share a bucket: keyed by the full address, the visitor would just
 * change source address per request and never hit the limit. An IPv4-mapped
 * address (`::ffff:a.b.c.d`) shares the bucket of its IPv4 form, and IPv4 is
 * counted per address. `null` (no platform-set IP) becomes the shared
 * `unknown` bucket rather than a per-visitor one, and so does a value that
 * is not a recognized literal.
 */
export function claimIpKey(ip: string | null): string {
  return `claim-ip:${ip === null ? "unknown" : ipBucket(ip)}`;
}

/** Quota identifier for the status polls of one network, bucketed like `claimIpKey`. */
export function statusIpKey(ip: string | null): string {
  return `status-ip:${ip === null ? "unknown" : ipBucket(ip)}`;
}

/** Quota identifier for the nonce requests of one network, bucketed like `claimIpKey`. */
export function nonceIpKey(ip: string | null): string {
  return `nonce-ip:${ip === null ? "unknown" : ipBucket(ip)}`;
}

/** Quota identifier for the contact messages of one network, bucketed like `claimIpKey`. */
export function contactIpKey(ip: string | null): string {
  return `contact-ip:${ip === null ? "unknown" : ipBucket(ip)}`;
}

/** The rate-limit bucket of one address: IPv4 per address, IPv6 per /64. */
function ipBucket(ip: string): string {
  if (isIpv4(ip)) {
    return ip;
  }
  const groups = ipv6Groups(ip);
  if (groups === null) {
    return "unknown";
  }
  // IPv4-mapped (::ffff:a.b.c.d) is the same connection as the IPv4 form.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(":")}::/64`;
}

/** Recognizes an IPv4 or IPv6 literal; anything else degrades to "unknown". */
function isIpLiteral(value: string): boolean {
  return isIpv4(value) || isIpv6(value);
}

function isIpv4(value: string): boolean {
  return ipv4Bytes(value) !== null;
}

function ipv4Bytes(value: string): [number, number, number, number] | null {
  const parts = value.split(".");
  if (parts.length !== 4) {
    return null;
  }
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255) {
      return null;
    }
    bytes.push(Number(part));
  }
  return [bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0];
}

/**
 * A pragmatic IPv6 literal check: hex groups separated by colons, at most one
 * `::`, exactly eight groups without it and at most seven with it (the
 * ellipsis expands to at least one), where a dotted IPv4 tail counts as two
 * groups and may only be the very last group of the whole address. Not a
 * full validator: its only job is to recognize the address the platform hands
 * over and to degrade anything else to "unknown" instead of using a crafted
 * value as a rate-limit bucket.
 */
function isIpv6(value: string): boolean {
  return ipv6Groups(value) !== null;
}

/**
 * The eight 16-bit groups of an IPv6 literal, or `null` when it is not one.
 * `::` expands to the zero groups that fill the address to eight.
 */
function ipv6Groups(value: string): number[] | null {
  if (value.length < 2 || value.length > 45 || !/^[0-9a-fA-F:.]+$/.test(value)) {
    return null;
  }
  const parts = value.split("::");
  if (parts.length > 2) {
    return null;
  }
  const hasEllipsis = parts.length === 2;
  const [head = "", tail = ""] = parts;
  if (hasEllipsis && head === "" && tail === "") {
    return null;
  }
  // The dotted group is the whole address's last group only: the tail's when
  // the address has one, the head's (the whole address) otherwise.
  const headGroups = parseGroups(head, !hasEllipsis);
  const tailGroups = parseGroups(tail, hasEllipsis);
  if (headGroups === null || tailGroups === null) {
    return null;
  }
  const count = headGroups.length + tailGroups.length;
  if (hasEllipsis ? count >= 8 : count !== 8) {
    return null;
  }
  const missing = 8 - count;
  return [...headGroups, ...new Array<number>(missing).fill(0), ...tailGroups];
}

/** The groups of one side of `::`; an IPv4 tail counts as two. */
function parseGroups(part: string, dottedLastAllowed: boolean): number[] | null {
  if (part === "") {
    return [];
  }
  const groups = part.split(":");
  const parsed: number[] = [];
  for (const [index, group] of groups.entries()) {
    const isLast = index === groups.length - 1;
    if (group.includes(".")) {
      if (!isLast || !dottedLastAllowed) {
        return null;
      }
      const bytes = ipv4Bytes(group);
      if (bytes === null) {
        return null;
      }
      parsed.push((bytes[0] << 8) | bytes[1]);
      parsed.push((bytes[2] << 8) | bytes[3]);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
      return null;
    }
    parsed.push(Number.parseInt(group, 16));
  }
  return parsed;
}
