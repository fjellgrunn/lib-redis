import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./fixture.mjs";

test(
  "redis publishes one winner, rejects stale versions and reopens the winner",
  { skip: !process.env.FJELL_REDIS_SOCKET },
  async (t) => {
    const { store, reopen } = await fixture(t);
    const scope = "lab/" + randomUUID();
    assert.equal(await store.load(scope), null);
    assert.equal(await store.commit(scope, null, "first"), true);
    assert.equal(await store.commit(scope, null, "duplicate"), false);
    const initial = await store.load(scope);
    assert.equal(initial.body, "first");
    const options = ["left", "right", "third"];
    const results = await Promise.all(
      options.map((value) => store.commit(scope, initial.token, value)),
    );
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(await store.commit(scope, initial.token, "stale"), false);
    assert.equal(await store.load(scope.toUpperCase()), null);
    const fresh = await reopen(),
      row = await fresh.load(scope);
    assert.equal(row.body, options[results.indexOf(true)]);
    assert.notEqual(row.token, initial.token);
    await assert.rejects(
      fresh.commit(scope, row.token, "x".repeat(fresh.maxBytes + 1)),
      RangeError,
    );
    assert.deepEqual(await fresh.load(scope), row);
  },
);

test(
  "a key with a TTL cannot serve as durable evidence",
  { skip: !process.env.FJELL_REDIS_SOCKET },
  async (t) => {
    const { store, client } = await fixture(t);
    const scope = "lab/" + randomUUID();
    await store.commit(scope, null, "saved");
    const { token } = await store.load(scope);
    await client.expire("fjell:decisions:1:" + Buffer.from(scope).toString("base64url"), 120);
    await assert.rejects(store.load(scope), /expire/);
    await assert.rejects(store.commit(scope, token, "later"), /expire/);
  },
);
