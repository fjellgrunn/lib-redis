import type { RedisClientType } from "redis";
/** Use a dedicated, persistent, noeviction primary, without a TTL. */
export declare class RedisDecisionStore {
    #private;
    readonly backend = "redis";
    readonly maxBytes: number;
    constructor(client: Pick<RedisClientType, "sendCommand">);
    load(scope: string): Promise<{
        token: string;
        body: string;
    } | null>;
    commit(scope: string, token: string | null, body: string): Promise<boolean>;
}
