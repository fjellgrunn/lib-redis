import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import {
  RedisStore,
  StoreCodec,
  InvalidStorage,
  Conflict,
  Duplicate,
} from "@fjell/lib-redis";

const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url)),
  );
const domain = read("ledger");
const rows = read("ledger-items");
const entry = rows[2];
const changed = { ...entry, category: "adjustment" };
const url = process.env.FJELL_REDIS_URL;
assert.ok(
  url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname),
  "FJELL_REDIS_URL must name a local server",
);

async function setup(t) {
  const db = await createClient({
    url,
    socket: { reconnectStrategy: false },
  }).connect();
  const scope = "a" + randomUUID();
  const c = new StoreCodec(domain, scope),
    d = new StoreCodec(domain, scope.toUpperCase());
  t.after(async () => {
    try {
      for (const codec of [c, d])
        for (const row of rows) await db.del(codec.address(row.key));
    } finally {
      await db.close();
    }
  });
  return { db, c, d, store: new RedisStore(db, c) };
}

test("full snapshot operations, typed identities and isolated scopes", async (t) => {
  const { db, d, store } = await setup(t);
  const other = new RedisStore(db, d);
  assert.equal(await store.get(entry.key), null);
  for (const row of rows) {
    await store.create(row);
    assert.deepEqual(await store.get(row.key), row);
    assert.equal(await other.get(row.key), null);
  }
  await other.create(entry);
  await assert.rejects(store.create(changed), Duplicate);
  await assert.rejects(store.replace(entry, rows[3]), InvalidStorage);
  await assert.rejects(store.replace(entry, null));
  await assert.rejects(store.replace(entry, { ...changed, extra: 1 }));
  assert.deepEqual(await store.get(entry.key), entry);
  await store.replace(entry, changed);
  await assert.rejects(store.remove(entry), Conflict);
  await assert.rejects(store.replace(entry, changed), Conflict);
  assert.deepEqual(await store.get(entry.key), changed);
  assert.deepEqual(await other.get(entry.key), entry);
  await store.remove(changed);
  assert.equal(await store.get(entry.key), null);
  await assert.rejects(store.replace(changed, entry), Conflict);
  await assert.rejects(store.remove(entry), Conflict);
});

test("request and write values are captured before yielding to I/O", async (t) => {
  const { store } = await setup(t);
  const input = structuredClone(entry);
  const creating = store.create(input);
  input.amountMinor = 0;
  await creating;
  const reading = store.get(input.key);
  input.key.pk = 1;
  assert.deepEqual(await reading, entry);
});

test("racing clients produce one winner per distinct edit", async (t) => {
  const { store, c } = await setup(t);
  const peers = await Promise.all(
    Array.from({ length: 6 }, () =>
      createClient({ url, socket: { reconnectStrategy: false } }).connect(),
    ),
  );
  t.after(() => Promise.all(peers.map((p) => p.close())));
  async function race(action, expected, prefix) {
    const results = await Promise.all(
      peers.map(async (client, i) => {
        const row = { ...entry, category: prefix + i };
        try {
          await action(new RedisStore(client, c), row);
          return row;
        } catch (err) {
          assert.ok(err instanceof expected);
          return null;
        }
      }),
    );
    const winners = results.filter(Boolean);
    assert.equal(winners.length, 1);
    assert.deepEqual(await store.get(entry.key), winners[0]);
    return winners[0];
  }
  const initial = await race((s, row) => s.create(row), Duplicate, "op");
  await race((s, row) => s.replace(initial, row), Conflict, "revision");
});

test("expiry belongs to the key and replacement cannot resurrect it", async (t) => {
  const { db, c } = await setup(t);
  for (const ttl of [0, -1, false, 2147483648, 1.5])
    assert.throws(() => new RedisStore(db, c, ttl), RangeError);
  const store = new RedisStore(db, c, 60000),
    key = c.address(entry.key);
  await store.create(entry);
  assert.ok((await db.pTTL(key)) > 0 && (await db.pTTL(key)) <= 60000);
  await db.pExpire(key, 30000);
  await store.replace(entry, changed);
  assert.ok((await db.pTTL(key)) > 0 && (await db.pTTL(key)) <= 30000);
  await db.pExpire(key, 0);
  assert.equal(await store.get(entry.key), null);
  await assert.rejects(store.replace(changed, entry), Conflict);
});

test("misrouted and malformed values survive guarded writes", async (t) => {
  const { db, c, d, store } = await setup(t);
  const key = c.address(entry.key);
  for (const value of [
    d.pack(entry).body,
    c.pack(rows[3]).body,
    "",
    "{}",
    Buffer.from([0xff]),
    Buffer.from("\ufeff" + c.pack(entry).body),
  ]) {
    await db.set(key, value);
    await assert.rejects(store.get(entry.key), InvalidStorage);
    await assert.rejects(store.remove(entry), Conflict);
    await assert.rejects(store.create(entry), Duplicate);
    assert.equal(await db.strLen(key), Buffer.byteLength(value));
  }
  await db.del(key);
  await db.lPush(key, "wrong");
  await assert.rejects(store.get(entry.key), /WRONGTYPE/);
});

test("unexpected protocol responses are never treated as success", async () => {
  const client = {
    async sendCommand() {
      return 42;
    },
  };
  const s = new RedisStore(client, new StoreCodec(domain, "a"));
  await assert.rejects(s.create(entry), InvalidStorage);
  await assert.rejects(s.get(entry.key), InvalidStorage);
  await assert.rejects(s.remove(entry), InvalidStorage);
});
