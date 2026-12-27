import { strict as assert } from "node:assert";
import { isAbsolute } from "node:path";
import { createClient } from "redis";
import { RedisDecisionStore } from "@fjell/lib-redis/decisions";
export async function fixture(t) {
  const path = process.env.FJELL_REDIS_SOCKET;
  assert(path && isAbsolute(path), "Use a disposable local Redis socket");
  let client;
  async function open() {
    if (client?.isOpen) await client.close();
    client = await createClient({ socket: { path, reconnectStrategy: false } }).connect();
    return new RedisDecisionStore(client);
  }
  t.after(async () => {
    if (client?.isOpen) await client.close();
  });
  return {
    store: await open(),
    reopen: open,
    get client() {
      return client;
    },
  };
}
