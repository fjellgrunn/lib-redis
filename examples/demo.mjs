import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { RedisStore, StoreCodec } from "@fjell/lib-redis";

const url = process.env.FJELL_REDIS_URL;
if (
  !url ||
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
)
  throw Error("Use an isolated local Redis server");
const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)),
  );
const codec = new StoreCodec(read("cup"), randomUUID());
const current = codec
  .snapshot(read("cup-items"))
  .find((row) => row.key.kt === "registration");
const client = await createClient({
  url,
  socket: { reconnectStrategy: false },
}).connect();
try {
  const store = new RedisStore(client, codec, 60000);
  await store.create(current);
  await store.replace(current, { ...current, shirt: 17 });
  const updated = await store.get(current.key);
  if (updated?.shirt !== 17) throw Error("Roster mismatch");
  console.log(
    JSON.stringify({ registration: updated.key.pk, shirt: updated.shirt }),
  );
  await store.remove(updated);
} finally {
  await client.close();
}
