import { RELEASE_MINT_SCRIPT, RELEASE_PENDING_SCRIPT } from "./upstash";

/**
 * An in-memory stand-in for the Upstash Redis REST client, for the unit tests
 * of `UpstashAbuseStore` — no network, no secrets.
 *
 * It implements exactly the commands the store and `@upstash/ratelimit` use
 * (SET with NX/EX, GETDEL, INCR, EVAL) with the same atomicity as a Redis
 * server: every command reads and writes in one synchronous step, after an
 * `await` that lets concurrent calls interleave *between* commands. A store
 * that spread one logical step over two commands would fail the concurrency
 * tests; a real Redis would fail it the same way, only harder to see.
 */

type Entry = { value: string; expiresAtMs: number };

/** The expiry of an entry without a TTL. */
const NO_EXPIRY = 0;

export class FakeRedis {
  readonly data = new Map<string, Entry>();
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

  async getdel(key: string): Promise<string | null> {
    await null;
    this.commands.push(`getdel ${key}`);
    const entry = this.living(key);
    if (entry === undefined) {
      return null;
    }
    this.data.delete(key);
    return entry.value;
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
    if (script === RELEASE_MINT_SCRIPT) {
      // The mint-quota release: DECR only an existing key, keeping its TTL,
      // exactly as the store's decrement-only script does.
      const entry = this.living(key);
      if (entry === undefined) {
        return 0;
      }
      const count = Number(entry.value) - 1;
      this.data.set(key, { value: String(count), expiresAtMs: entry.expiresAtMs });
      return count;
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

  pipeline() {
    const redis = this;
    const steps: Array<() => unknown> = [];
    const chain = {
      set(key: string, value: string, opts?: { ex?: number; nx?: boolean }) {
        steps.push(() => {
          redis.commands.push(`set ${key}`);
          const existing = redis.living(key);
          if (opts?.nx === true && existing !== undefined) {
            return null;
          }
          redis.data.set(key, {
            value,
            expiresAtMs: opts?.ex === undefined ? NO_EXPIRY : Date.now() + opts.ex * 1000,
          });
          return "OK";
        });
        return chain;
      },
      incr(key: string) {
        steps.push(() => {
          redis.commands.push(`incr ${key}`);
          const entry = redis.living(key);
          const value = entry === undefined ? 0 : Number(entry.value);
          const count = value + 1;
          // INCR keeps the key's TTL, exactly as Redis does.
          redis.data.set(key, {
            value: String(count),
            expiresAtMs: entry?.expiresAtMs ?? NO_EXPIRY,
          });
          return count;
        });
        return chain;
      },
      async exec(): Promise<unknown[]> {
        await null;
        return steps.map((step) => step());
      },
    };
    return chain;
  }
}
