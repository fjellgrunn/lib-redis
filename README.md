# @fjell/lib-redis · TypeScript

**Release 0.2.0** · [Store Decisions in Redis](DECISIONS.md) with `@fjell/lib-redis/decisions`.

Reads and writes individual Items in Redis. Create a missing key, replace a matching value without extending its lifetime, or remove a matching value.

[Source release 0.2.0](https://github.com/fjellgrunn/lib-redis/releases/tag/v0.2.0) · [Tests](tests) · [Integration checks](docs/playbooks.md)

## Replace one value

Read a complete Item and use it as the expected value in a conditional replacement. If the value changed or expired, re-read before retrying. Test that an update preserves the remaining lifetime of an expiring key.

**Public API** · `RedisStore`

## Install in an application

Use Node.js 22.14+ or 24 with npm. Install this source archive in your application and commit the lockfile.

```sh
npm install --save-exact https://github.com/fjellgrunn/lib-redis/releases/download/v0.2.0/fjell-lib-redis-0.2.0.tgz
```

[API reference](https://getfjell.com/lib-redis.html?language=typescript) · [Diagram](https://getfjell.com/diagrams.html?language=typescript#flow-lib-redis) · [Dependencies](https://getfjell.com/architecture.html?language=typescript#part-lib-redis)

## Run the example

This is a v0.2.0 source project. Start in a clean checkout with Node.js 22.14+ or 24.
Run an isolated local Redis instance with scripting and `KEEPTTL` support. CI uses Redis 8 on a dynamically assigned port. The commands below assume a disposable server on port 6379. Tests use private synthetic scopes and never flush the database.

```sh
export FJELL_REDIS_URL=redis://127.0.0.1:6379
npm ci && npm run example
```

The conditional update changes one field on record 0 to 17. The read returns 17. The conditional removal deletes only that matching value.

<details>
<summary>Sample application · fixture values and source</summary>

The example updates registration zero to shirt 17, reads it back and removes only its own matching record.

```js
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
```

</details>

## When to use it

Use RedisStore for a direct read, create-if-absent, compare-and-replace or compare-and-remove of one full Item. Each command uses one key and preserves the complete parent coordinate. Writes compare the original canonical body including its events and references.

For listing children, use MongoDB or SQL. For an immutable historical report, use a snapshot store. A cache with eviction or expiry cannot establish that a customer record has ceased to exist.

## Single-key behavior

| Call | Redis operation | Result |
| --- | --- | --- |
| `get` | `GET` and a strict UTF-8 and address check | Complete Item or absence. Invalid bytes fail. |
| `create` | `SET … NX` with optional `PX` | Duplicate on an occupied address. No replacement. |
| `replace` | Lua compares the original bytes, then `SET … KEEPTTL` | Conflict if missing, expired or different. Never moves a key. |
| `remove` | Lua compares the original bytes, then `DEL` | Conditional hard delete of this key only. |

The [codec](https://github.com/fjellgrunn/store-codec) scopes every address. Set a TTL of 1–2,147,483,647 milliseconds on creation or omit it for no expiry. A read or replacement leaves the expiry deadline alone. A value changed away and back to the exact original bytes compares equal. Add a monotone domain revision if that matters to the business.

Use a direct connection to the Redis primary, without client-side caching or key prefix rewriting. The application owns credentials, connection lifecycle, timeout, retry settings and access policy. Authorize before deriving a scope, use the driver's ordinary UTF-8 byte representation, restrict access to the intended keys and protect connections outside the loopback lab. A returned error after a lost response can have an unknown write outcome. Never assume a cross-key transaction, durability, parent existence, or atomicity across databases. The store neither scans keys nor performs automatic retries.

## Verify a change

```sh
export FJELL_REDIS_URL=redis://127.0.0.1:6379
npm ci && npm test && npm run example && npm pack --dry-run
```

Use the pinned revisions in this repository. See the [playbooks](docs/playbooks.md)
for failure cases and the [Apache 2.0 license](LICENSE) for terms.
