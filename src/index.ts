/** Single-key Fjell operations on a caller-owned node-redis client. */
import { RESP_TYPES, type RedisClientType } from "redis";
import {
  Conflict,
  Duplicate,
  InvalidStorage,
  StoreCodec,
  type Key,
  type Packet,
  type Snapshot,
  type Store,
} from "@fjell/store-codec";
export {
  Conflict,
  Duplicate,
  InvalidStorage,
  StoreCodec,
} from "@fjell/store-codec";
export type { Key, Snapshot, Store } from "@fjell/store-codec";

const change = `local body = redis.call("GET", KEYS[1])
if body ~= ARGV[1] then return 0 end
if #ARGV == 1 then return redis.call("DEL", KEYS[1]) end
redis.call("SET", KEYS[1], ARGV[2], "KEEPTTL")
return 1`;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export class RedisStore implements Store {
  readonly #client: Pick<RedisClientType, "sendCommand">;
  readonly #codec: StoreCodec;
  readonly #ttl: number | undefined;

  constructor(
    client: Pick<RedisClientType, "sendCommand">,
    codec: StoreCodec,
    ttlMs?: number,
  ) {
    if (
      ttlMs !== undefined &&
      (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 2_147_483_647)
    )
      throw new RangeError("Invalid TTL");
    this.#client = client;
    this.#codec = codec;
    this.#ttl = ttlMs;
  }

  async get(request: Key): Promise<Snapshot | null> {
    const key = structuredClone(request);
    const value = await this.#client.sendCommand<unknown>(
      ["GET", this.#codec.address(key)],
      { typeMapping: { [RESP_TYPES.BLOB_STRING]: Buffer } },
    );
    if (value === null) return null;
    if (!Buffer.isBuffer(value)) throw new InvalidStorage();
    try {
      return this.#codec.unpack(decoder.decode(value), key);
    } catch {
      throw new InvalidStorage();
    }
  }

  /** Optional expiry is applied only to a new record. */
  async create(value: Snapshot): Promise<void> {
    const { address, body } = this.#codec.pack(value);
    const args = ["SET", address, body, "NX"];
    if (this.#ttl !== undefined) args.push("PX", String(this.#ttl));
    const created = await this.#client.sendCommand<unknown>(args);
    if (created === null) throw new Duplicate();
    if (created !== "OK") throw new InvalidStorage();
  }

  async #write(expected: Packet, next?: Packet): Promise<void> {
    const args = ["EVAL", change, "1", expected.address, expected.body];
    if (next) {
      if (next.address !== expected.address) throw new InvalidStorage();
      args.push(next.body);
    }
    const changed = await this.#client.sendCommand<unknown>(args);
    if (changed === 0) throw new Conflict();
    if (changed !== 1) throw new InvalidStorage();
  }

  async replace(expected: Snapshot, next: Snapshot): Promise<void> {
    return this.#write(this.#codec.pack(expected), this.#codec.pack(next));
  }

  async remove(expected: Snapshot): Promise<void> {
    return this.#write(this.#codec.pack(expected));
  }
}
