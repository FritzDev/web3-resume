import { CONSUME_MINT_SCRIPT, RELEASE_MINT_SCRIPT, RELEASE_PENDING_SCRIPT } from "./upstash";

/**
 * An in-memory stand-in for the Upstash Redis REST client, for the unit tests
 * of `UpstashAbuseStore` — no network, no secrets.
 *
 * It implements exactly the commands the store and `@upstash/ratelimit` use
 * (SET with NX/EX, GETDEL, EVAL) with the same atomicity as a Redis server:
 * every command reads and writes in one synchronous step, after an `await`
 * that lets concurrent calls interleave *between* commands. A store that
 * spread one logical step over two commands would fail the concurrency
 * tests; a real Redis would fail it the same way, only harder to see.
 */

type Entry = { value: string; expiresAtMs: number };
/** A Redis set: its members and the expiry of the whole set. */
type SetEntry = { members: Set<string>; expiresAtMs: number };

/** The expiry of an entry without a TTL. */
const NO_EXPIRY = 0;

/**
 * The client's own habit: a stored string that parses as JSON comes back as the
 * parsed value (an object, a number), and a missing key as `null`. Code that
 * reads a stored JSON record must therefore cope with an object.
 */
function asUpstashValue(value: string | undefined): unknown {
  if (value === undefined) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export class FakeRedis {
  readonly data = new Map<string, Entry>();
  /** Redis sets (the mint units' tokens), beside the string entries. */
  readonly sets = new Map<string, SetEntry>();
  /** Every command, in order, as `name key` — to assert call shapes. */
  readonly commands: string[] = [];

  /** What a real Redis does with a key when its TTL has passed. */
  private living(key: string): Entry | undefined {
    const entry = this.data.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (entry.expiresAtMs !== NO_EXPIRY && entry.expiresAtMs <= Date.now()) {
      this.data.delete(key);
      return undefined;
    }
    return entry;
  }

  /** `living`, for sets. */
  private livingSet(key: string): SetEntry | undefined {
    const entry = this.sets.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (entry.expiresAtMs !== NO_EXPIRY && entry.expiresAtMs <= Date.now()) {
      this.sets.delete(key);
      return undefined;
    }
    return entry;
  }

  async set(
    key: string,
    value: string,
    opts?: { ex?: number; nx?: boolean },
  ): Promise<"OK" | null> {
    await null;
    this.commands.push(`set ${key}`);
    const existing = this.living(key);
    if (opts?.nx === true && existing !== undefined) {
      return null;
    }
    this.data.set(key, {
      value,
      expiresAtMs: opts?.ex === undefined ? NO_EXPIRY : Date.now() + opts.ex * 1000,
    });
    return "OK";
  }

  async get(key: string): Promise<unknown> {
    await null;
    this.commands.push(`get ${key}`);
    return asUpstashValue(this.living(key)?.value);
  }

  async getdel(key: string): Promise<unknown> {
    await null;
    this.commands.push(`getdel ${key}`);
    const entry = this.living(key);
    if (entry === undefined) {
      return null;
    }
    this.data.delete(key);
    return asUpstashValue(entry.value);
  }

  async eval(script: string, keys: string[], args: unknown[]): Promise<unknown> {
    await null;
    const [key = ""] = keys;
    this.commands.push(`eval ${key}`);
    if (script === RELEASE_PENDING_SCRIPT) {
      const [token] = args;
      const entry = this.living(key);
      if (entry !== undefined && entry.value === token) {
        this.data.delete(key);
        return 1;
      }
      return 0;
    }
    if (script === CONSUME_MINT_SCRIPT) {
      // The mint take-or-refuse: SET NX EX creates the day's counter with
      // its TTL once, INCR counts the take, and a take above the limit is
      // given straight back — it never counts, and its token is never
      // recorded, exactly as the store's script does.
      const [ttlSeconds = 1, limit = 0, token = ""] = args as [number, number, string];
      const unitsKey = keys[1] ?? "";
      let entry = this.living(key);
      if (entry === undefined) {
        entry = { value: "0", expiresAtMs: Date.now() + ttlSeconds * 1000 };
        this.data.set(key, entry);
      }
      const count = Number(entry.value) + 1;
      if (count > limit) {
        // Given straight back, like the script's DECR: the refusal returns
        // the counter it restored.
        return [count - 1, 0];
      }
      this.data.set(key, { value: String(count), expiresAtMs: entry.expiresAtMs });
      let units = this.livingSet(unitsKey);
      if (units === undefined) {
        units = { members: new Set(), expiresAtMs: NO_EXPIRY };
        this.sets.set(unitsKey, units);
      }
      units.members.add(token);
      // The script's EXPIRE: every allowed take keeps the set at the same
      // two-day TTL as its counter.
      units.expiresAtMs = Date.now() + ttlSeconds * 1000;
      return [count, 1];
    }
    if (script === RELEASE_MINT_SCRIPT) {
      // The single-use give-back: it counts only when it consumes its
      // unit's token (SREM), and decrements only a counter above zero.
      const [token = ""] = args as [string];
      const units = this.livingSet(keys[1] ?? "");
      if (units === undefined || !units.members.delete(token)) {
        return 0;
      }
      const entry = this.living(key);
      const count = entry === undefined ? 0 : Number(entry.value);
      if (count <= 0) {
        return 0;
      }
      this.data.set(key, {
        value: String(count - 1),
        expiresAtMs: entry?.expiresAtMs ?? NO_EXPIRY,
      });
      return count - 1;
    }
    if (script.includes('redis.call("INCRBY"')) {
      // The fixed-window limit script of @upstash/ratelimit 2.2.4: one
      // INCRBY, one PEXPIRE on the first hit, both inside the script.
      const [tokens = 0, windowMs = 1, incrementBy = 1] = args as number[];
      const entry = this.living(key);
      const count = (entry === undefined ? 0 : Number(entry.value)) + incrementBy;
      this.data.set(key, {
        value: String(count),
        expiresAtMs:
          count === incrementBy ? Date.now() + windowMs : (entry?.expiresAtMs ?? NO_EXPIRY),
      });
      return [count, tokens];
    }
    throw new Error(`FakeRedis has no implementation for this script: ${script.slice(0, 60)}`);
  }
}
