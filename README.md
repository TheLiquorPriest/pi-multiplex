# pi-multiplex

Agnostic multiplexed multi-seat rooms, declarative capability membranes, zero-copy `O(1)` copy-on-write (`CoW`) session lineage, race-free check-before-park mailboxes, composable barriers (`any`, `all`, `quorum`, `SeatFaultSignal`), durable named stage queues, collaborative multi-part `CAS` artifacts, and `< 5 ms` zero-worker read-plane views built strictly over `@earendil-works/pi-durable`, `@earendil-works/pi-schema`, `@earendil-works/chord`, and `@earendil-works/pi-telemetry`.

## Exports

- `pi-multiplex` (`./dist/index.js`) — Core primitives, `pi-durable` document/signal tokens, and transaction operations.
- `pi-multiplex/schemas` (`./dist/schemas.js`) — Browser-safe `@earendil-works/pi-schema` definitions and TypeScript types (`0` Node/Bun builtins).
- `pi-multiplex/read-plane` (`./dist/read-plane.js`) — Zero-worker seat-scoped `readMultiplexView` query engine.

## Runtime Support

- Bun `>= 1.4.5`
- Node.js `>= 22.23.0` (compiled pure-ESM `./dist/**` artifacts with `.d.ts` declarations)

## License

MIT — see [LICENSE](./LICENSE).
