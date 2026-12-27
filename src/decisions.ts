import type { RedisClientType } from "redis";
import { randomUUID } from "node:crypto";

// Compare and publish in one command on one hash slot. An expiring value
// means the key is misconfigured. Never accidentally promote it to permanent.
const publish = [
  "local ttl=redis.call('PTTL',KEYS[1])",
  "if ttl>=0 then return redis.error_reply('decision key must not expire') end",
  "local v=redis.call('GET',KEYS[1])",
  "if v then",
  "  if ARGV[1]=='' or string.sub(v,1,36)~=ARGV[1] then return 0 end",
  "elseif ARGV[1]~='' then return 0 end",
  "redis.call('SET',KEYS[1],ARGV[2])",
  "return 1",
].join("\n");
const lookup = [
  "if redis.call('PTTL',KEYS[1])>=0 then return redis.error_reply('decision key must not expire') end",
  "return redis.call('GET',KEYS[1])",
].join("\n");

/** Use a dedicated, persistent, noeviction primary, without a TTL. */
export class RedisDecisionStore {
  readonly backend = "redis";
  readonly maxBytes = 8 * 1024 * 1024;
  readonly #client: Pick<RedisClientType, "sendCommand">;

  constructor(client: Pick<RedisClientType, "sendCommand">) {
    this.#client = client;
  }

  #key(scope: string) {
    return "fjell:decisions:1:" + Buffer.from(scope).toString("base64url");
  }

  async load(scope: string) {
    const value = await this.#client.sendCommand<unknown>(["EVAL", lookup, "1", this.#key(scope)]);
    if (value === null) return null;
    if (typeof value !== "string" || !/^[0-9a-f-]{36}\n/.test(value))
      throw new Error("Invalid decision value");
    return { token: value.slice(0, 36), body: value.slice(37) };
  }

  async commit(scope: string, token: string | null, body: string) {
    if (!body || Buffer.byteLength(body) > this.maxBytes)
      throw new RangeError("Invalid image size");
    if (token !== null && !/^[0-9a-f-]{36}$/.test(token)) throw new TypeError("Invalid generation");
    const reply = await this.#client.sendCommand<unknown>([
      "EVAL",
      publish,
      "1",
      this.#key(scope),
      token ?? "",
      randomUUID() + "\n" + body,
    ]);
    if (reply !== 0 && reply !== 1) throw new Error("Unexpected Redis commit result");
    return reply === 1;
  }
}
