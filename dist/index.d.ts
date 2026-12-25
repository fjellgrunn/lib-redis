/** Single-key Fjell operations on a caller-owned node-redis client. */
import { type RedisClientType } from "redis";
import { StoreCodec, type Key, type Snapshot, type Store } from "@fjell/store-codec";
export { Conflict, Duplicate, InvalidStorage, StoreCodec, } from "@fjell/store-codec";
export type { Key, Snapshot, Store } from "@fjell/store-codec";
export declare class RedisStore implements Store {
    #private;
    constructor(client: Pick<RedisClientType, "sendCommand">, codec: StoreCodec, ttlMs?: number);
    get(request: Key): Promise<Snapshot | null>;
    /** Optional expiry is applied only to a new record. */
    create(value: Snapshot): Promise<void>;
    replace(expected: Snapshot, next: Snapshot): Promise<void>;
    remove(expected: Snapshot): Promise<void>;
}
