# pi-multiplex

Agnostic multiplexed multi-seat rooms, declarative capability membranes, zero-copy `O(1)` copy-on-write (`CoW`) session lineage, race-free check-before-park mailboxes, composable barriers (`any`, `all`, `quorum`, `SeatFaultSignal`), durable named stage queues, collaborative multi-part `CAS` artifacts, and `< 5 ms` zero-worker read-plane views built strictly over `@earendil-works/pi-durable`, `@earendil-works/pi-schema`, `@earendil-works/chord`, and `@earendil-works/pi-telemetry`.

## Exports

- `pi-multiplex` (`./dist/index.js`) — Core primitives, `pi-durable` document/signal tokens, and transaction operations.
- `pi-multiplex/schemas` (`./dist/schemas.js`) — Browser-safe `@earendil-works/pi-schema` definitions and TypeScript types (`0` Node/Bun builtins).
- `pi-multiplex/read-plane` (`./dist/read-plane.js`) — Zero-worker seat-scoped `readMultiplexView` query engine.

## Runtime Support

- Bun `>= 1.4.5`
- Node.js `>= 22.23.0` (compiled pure-ESM `./dist/**` artifacts with `.d.ts` declarations)

## A room in one transaction

Use one Pi Session per storage and initialize its lineage before registering seats.
Each room has its own sequence. Every archetype requires membership and all of
the room's required capabilities.

```js
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createSession, MemoryStorage } from "@earendil-works/pi-durable";
import {
  initSessionLineage, registerSeat, createChannel, postChannelMessage,
  waitForMessages, readMultiplexView,
} from "pi-multiplex";

const storage = new MemoryStorage();
const session = createSession(storage);
try {
  await session.commit(async tx => {
    await initSessionLineage(tx, { sessionId: "demo" });
    await registerSeat(tx, { id: "a", name: "Alex", kind: "human" });
    await registerSeat(tx, { id: "b", name: "Bo", kind: "external" });
    await createChannel(tx, { id: "review", archetype: "private", members: ["a", "b"] });
    await postChannelMessage(tx, {
      fromSeatId: "a", channelId: "review", delivery: "passive", payload: "Ready to review",
    });
  }, ctx);
  const result = await session.commit(tx => waitForMessages(tx, {
    seatId: "b", channelId: "review", mode: { kind: "any" },
  }), ctx);
  const view = await readMultiplexView(storage, { sessionId: "demo", viewerSeatId: "b" });
  console.log(result.status, view.messages);
} finally {
  await session.close(ctx);
}
```

## Delivery and reads

- Pass the waiting Pi task's `taskId` to `waitForMessages`. A parked result carries
  the signal keys and deadline for Pi to sleep on. On wake, read the mailbox again
  to consume the replies. Faults that make the condition impossible wake the task
  on `SeatFaultSignal`.
- A post returns the committed message, Pi input drafts and scoped turn parks.
  The optional `wakeConversation(seat, message, tx, input)` can call the intended
  conversation's `admit(tx, input)` for a single admission. Pi requires admission
  before the first table write, including task signals. For fan-out, submit the
  returned drafts after commit using their stable request IDs. Keep external
  effects outside commit callbacks. Steer drafts reject idle conversations.
- A passive post makes no conversation admission. A staged post stays queued
  until `drainStage` atomically returns the messages addressed to drained seats.
- The read plane pins membership, documents and content to a commit. It calls the
  projector on each authorized message or artifact with its parts. Return `null`
  to omit an item. For paging, select one channel and pass the oldest returned
  sequence as the exclusive `beforeSeq`. Projected positions close gaps within
  the page. Use committed message keys for durable references.

## Forks and artifacts

Pass the parent header's `ancestry` as `parentAncestry` and a committed Pi storage
sequence as `forkSeq`. A fork writes only the child's header. Give reads a
`Map<string, Storage>` or a function resolving each session ID. In child writes,
call `await bindLineage(tx, resolver)` first to seed changed documents from the
frozen parent slices. Use the package mutations for all writes. They maintain
the `mux.index` commit marker and historical values needed on Pi stores that
retain only current session content.

When ancestry exceeds eight entries, call
`compactLineageBase(resolver, sessionId, ctx, { session, createStorage })` before
serving the new branch. Supply the owning Session if open. The storage factory
must register the new checkpoint with the resolver. A mutable map of plain
MemoryStorage instances can allocate the checkpoint automatically.

`mutateMuxArtifact` takes an `action` discriminator and `artifactId`. Include
`expectedRevision` to fence an artifact write. Editing also requires
`expectedPartRevision`. An amendment records its reason, reopens the locked
artifact and clears approvals. Promotion reads a frozen source and commits the
selected documents and parts together in the target transaction.

## Verification

Run `bun install --frozen-lockfile`, `bun run build`, `bun run typecheck`,
`bun run check:limits`, `bun run test` and `bun run test:node`. Set `RPH_PG_BIN`
to the directory containing PostgreSQL 17's `initdb` and `postgres` executables
and `TMPDIR` to a short, writable directory for the private Unix socket.
The latency tests use five warmups and assert p95 under 5 ms over 31 samples.

## License

MIT — see [LICENSE](./LICENSE).
