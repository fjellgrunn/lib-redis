# Store decisions in Redis

`@fjell/lib-redis/decisions` implements the storage contract from `@fjell/decisions/store`. Commit decision scopes atomically in a non-expiring Redis key using a single Lua operation. The ordinary Item API is unchanged.

Install Decisions 0.2.0 and this component together with Node.js 22.14+ or 24.

~~~sh
npm install --save-exact https://github.com/fjellgrunn/studio/releases/download/v0.2.0/fjell-decisions-0.2.0.tgz https://github.com/fjellgrunn/lib-redis/releases/download/v0.2.0/fjell-lib-redis-0.2.0.tgz
~~~

Supply `client`, a connected node-redis client pointed at the primary. The host must supply an authenticated `access` object with a scope, actor and authorization function. The calling application supplies the initial offers, goals and coverage in `seed`.

```js
import { StoredDecisions } from "@fjell/decisions/store";
import { RedisDecisionStore } from "@fjell/lib-redis/decisions";

const store = new RedisDecisionStore(client);
const host = new StoredDecisions(store, access);
await host.initialize(seed); // Only for a new scope
const decision = await host.current(0);
console.log(decision.ref.key, decision.answer);
```

To resume, construct the host again with the same scope and omit initialization. Pass `host.reader()` to observers. Keep the raw store and the host in trusted code.

## Persistence

The store uses one persistent string key per scope under `fjell:decisions:1:`. One Lua command compares the generation and writes a complete image. The adapter rejects keys with a TTL. The per-image limit is 8 MiB.

Use an isolated primary configured for persistence and `noeviction`. Authorize GET, SET, PTTL and EVAL on the application prefix. Ordinary cache eviction can remove receipts. Acknowledgement durability depends on the Redis persistence, replication and failover configuration. A replica promotion can lose acknowledged writes under asynchronous replication. Choose a different authority where that loss is unacceptable.

All changes to the protected facts, holds, permissions and bookings must go through the same authority. If records in another system change independently, its writes are outside this guarantee. Retry an uncertain approval with its original decision reference and request ID. External provisioning needs a separate protocol.

## Verify from source

Run `npm run build`, then `npm run test:decisions`. Use the isolated integration launcher in the source kit. It supplies FJELL_REDIS_SOCKET for this test. The test races three writers, checks the stored result after reopening and rejects stale or oversized replacements.
