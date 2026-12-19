import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { copyJson } from "@earendil-works/chord/json";
import { StorageRequestError, type Cursor, type DocumentAddress, type DocumentPoint, type DocumentRecord,
  type JsonObject, type Seq, type Storage, type Tx } from "@earendil-works/pi-durable";
import { arr, compile, equal, int, map, num, obj, opt, str, type Schema, type Static } from "@earendil-works/pi-schema";
import { MuxLineageDocToken, muxFamily, type MuxFamily } from "./docs.ts";
import { JsonValueSchema, MuxArtifactDocSchema, type MuxLineageDoc } from "./schemas.ts";

export type StorageResolver = Storage | ReadonlyMap<string, Storage> | ((sessionId: string) => Storage | undefined);
export type MuxAddress = Pick<DocumentAddress, "kind" | "key"> & { scope?: { kind: "session" } };
type Slice = { sessionId: string; maxSeq: number };
const scope = { kind: "session" } as const;
const ids = arr(str());
const catalogSchema = obj({
  channels: ids, artifacts: ids, active: ids, cursors: ids, stages: ids, deferred: ids,
  barrierCount: int({ minimum: 0 }), discardedAt: opt(num({ minimum: 0 })),
});
export type Catalog = Static<typeof catalogSchema>;
export const CatalogToken = muxFamily("mux.index", catalogSchema);
const Clock = muxFamily("mux.index", obj({ count: int({ minimum: 0 }) }));
const Previous = muxFamily("mux.index", obj({ value: map(JsonValueSchema) }));
const Head = muxFamily("mux.index", obj({}));
const WaitPage = muxFamily("mux.index", obj({ ids }));
export const Deferred = muxFamily("mux.index", obj({ keys: ids }));
export const ArtifactBase = muxFamily("mux.index", MuxArtifactDocSchema);
const pageSize = 64;
export async function indexBarrier(tx: Tx, index: Catalog, id: string) {
  const page = Math.floor(index.barrierCount++ / pageSize);
  (await tx.doc(WaitPage, `waits:${page}`, { ids: [] })).ids.push(id);
  index.active.push(id);
}
export async function* barrierKeys(tx: Tx, index: Catalog) {
  for (let page = 0; page * pageSize < index.barrierCount; page++) {
    const key = `waits:${page}`;
    const { ids } = await get(tx, WaitPage, key);
    yield* ids;
    await tx.retireDoc(WaitPage, key);
  }
}
export const Audit = muxFamily("mux.index", obj({ reason: str(), at: num(), seatId: opt(str()), artifactId: str(), revision: int() }));

export function validate<S extends Schema>(schema: S, input: unknown): Static<S> {
  const result = compile(schema).validate(input);
  if (!result.ok) throw new TypeError(JSON.stringify(result.errors));
  return result.value;
}

export function storageFor(source: StorageResolver, id: string): Storage {
  const storage = typeof source === "function" ? source(id) : "get" in source ? source.get(id) : source;
  if (!storage) throw new Error(`Missing storage for ${id}`);
  return storage;
}

export function point(maxSeq: number): DocumentPoint {
  return maxSeq === Infinity ? "current" : maxSeq as Seq;
}
export function slices(lineage: MuxLineageDoc): Slice[] {
  return [...lineage.ancestry, { sessionId: lineage.sessionId, maxSeq: Infinity }];
}
const addressOf = (kind: string, key?: string): DocumentAddress => ({ scope, kind, key });
const historyKey = (kind: string, key?: string) => JSON.stringify([kind, key]);

/**
 * Session content is current-only in Pi 1.10, even though address membership
 * is historical. Save the preimage in the changing commit. Its createdAt
 * is the exclusive upper bound for that value, including across retirements.
 * Immutable messages need no extra rows. Several writes to one address in
 * one Tx share one preimage, never an intermediate state.
 */
const captured = new WeakMap<Tx, Set<string>>();
async function capture(tx: Tx, kind: string, key: string, value: JsonObject) {
  const id = historyKey(kind, key);
  const set = captured.get(tx) ?? new Set<string>();
  if (set.has(id)) return;
  captured.set(tx, set);
  set.add(id);
  const clock = await tx.doc(Clock, id, { count: 0 });
  const revision = ++clock.count;
  await tx.doc(Previous, `${id}:${revision}`, { value });
}

const currentOnly = new WeakSet<Storage>();
export async function valueAt(storage: Storage, record: DocumentRecord, at: DocumentPoint, ctx: Context) {
  if (at !== "current" && !currentOnly.has(storage)) {
    try {
      return (await storage.document(record.id, at, ctx))?.value;
    } catch (error) {
      if (!(error instanceof StorageRequestError)) throw error;
      currentOnly.add(storage);
    }
  }
  const current = await storage.document(record.id, "current", ctx);
  if (at === "current" || record.kind === "mux.message") return current?.value;
  const id = historyKey(record.kind, record.key);
  const clock = await storage.findDocument(addressOf("mux.index", id), "current", ctx);
  if (!clock) return current?.value;
  const { count } = Clock.parse((await storage.document(clock.id, "current", ctx))?.value);
  let lo = 1, hi = count;
  let next: DocumentRecord | undefined;
  while (lo <= hi) {
    const n = Math.floor((lo + hi) / 2);
    const rev = await storage.findDocument(addressOf("mux.index", `${id}:${n}`), "current", ctx);
    if (!rev) throw new Error("Missing multiplex history");
    if (rev.createdAt <= at) lo = n + 1;
    else { next = rev; hi = n - 1; }
  }
  return next ? Previous.parse((await storage.document(next.id, "current", ctx))?.value).value : current?.value;
}

export async function lookup(source: StorageResolver, path: readonly Slice[], address: MuxAddress, ctx: Context) {
  for (let i = path.length - 1; i >= 0; i--) {
    ctx.abortSignal?.throwIfAborted();
    const { sessionId, maxSeq } = path[i];
    const storage = storageFor(source, sessionId);
    const at = point(maxSeq);
    const record = await storage.findDocument(addressOf(address.kind, address.key), at, ctx);
    if (record) return valueAt(storage, record, at, ctx);
  }
}

export async function byKind(source: StorageResolver, path: readonly Slice[], kind: string, ctx: Context) {
  const records = new Map<string, { storage: Storage; record: DocumentRecord; at: DocumentPoint }>();
  for (const { sessionId, maxSeq } of path) {
    const storage = storageFor(source, sessionId);
    const at = point(maxSeq);
    let cursor: Cursor | undefined;
    do {
      ctx.abortSignal?.throwIfAborted();
      const page = await storage.scanDocuments({ scope, kind, at }, 128, cursor, ctx);
      for (const record of page.items) {
        if (record.key !== undefined) records.set(record.key, { storage, record, at });
      }
      cursor = page.next;
    } while (cursor);
  }
  const result = new Map<string, JsonObject>();
  const entries = [...records];
  for (let i = 0; i < entries.length; i += 64) {
    const batch = await Promise.all(entries.slice(i, i + 64).map(async ([key, { storage, record, at }]) =>
      [key, await valueAt(storage, record, at, ctx)] as const));
    for (const [key, value] of batch) if (value) result.set(key, value);
  }
  return result;
}

// Pi stamps a new incarnation with the atomic commit sequence. Pin multi-key
// reads to that stamp so a membership change cannot race a content read.
const stamped = new WeakSet<Tx>();
async function stamp(tx: Tx) {
  if (stamped.has(tx)) return;
  stamped.add(tx);
  await tx.retireDoc(Head, "head");
  await tx.doc(Head, "head", {});
}
export async function snapshotPath(source: StorageResolver, id: string, ctx: Context) {
  const storage = storageFor(source, id);
  const head = await storage.findDocument(addressOf("mux.index", "head"), "current", ctx);
  const stamp = head ?? await storage.findDocument(addressOf("mux.lineage", "header"), "current", ctx);
  if (!stamp) throw new Error("Missing lineage");
  const leaf = { sessionId: id, maxSeq: Number(stamp.createdAt) };
  const doc = await resolved(source, [leaf], MuxLineageDocToken, "header", ctx);
  if (!doc || doc.sessionId !== id) throw new Error("Session mismatch");
  return { doc, path: [...doc.ancestry, leaf] };
}

export async function resolved<T extends JsonObject>(
  source: StorageResolver, path: readonly Slice[], token: MuxFamily<T>, key: string, ctx: Context,
) {
  const value = await lookup(source, path, { kind: token.definition.kind, key }, ctx);
  return value && token.parse(value);
}

const parents = new WeakMap<Tx, { source: StorageResolver; path: Slice[]; ctx: Context }>();
/** Attach the immutable parent slices once at the start of a child write transaction. */
export async function bindLineage(tx: Tx, source: StorageResolver, ctx = BACKGROUND_CONTEXT) {
  const lineage = await get(tx, MuxLineageDocToken, "header");
  if (lineage.disposition === "discarded") throw new Error("Discarded branch");
  parents.set(tx, { source, path: lineage.ancestry, ctx });
  return lineage;
}

export async function inherited<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string) {
  const binding = parents.get(tx);
  if (binding) return resolved(binding.source, binding.path, token, key, binding.ctx);
}

export async function get<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string, seed?: T): Promise<T> {
  const draft = await tx.doc(token, key, seed ? token.parse(copyJson(seed, { omitUndefinedProperties: true })) : null);
  // Draft proxies are revoked on commit and cannot be structuredCloned.
  return token.parse(JSON.parse(JSON.stringify(draft)));
}

export async function put<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string, input: NoInfer<T>) {
  const value = token.parse(copyJson(input, { omitUndefinedProperties: true }));
  await stamp(tx);
  const draft = await tx.doc(token, key, value);
  const old = token.parse(JSON.parse(JSON.stringify(draft)));
  if (!equal(old, value)) {
    if (token.definition.kind === "mux.message") throw new Error("Duplicate message key");
    await capture(tx, token.definition.kind, key, old);
    for (const k of Object.keys(old)) if (!Object.hasOwn(value, k)) Reflect.deleteProperty(draft, k);
    for (const [k, v] of Object.entries(value)) if (!equal(old[k], v)) Reflect.set(draft, k, v);
  }
  return value;
}

export async function retire<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string) {
  await capture(tx, token.definition.kind, key, await get(tx, token, key));
  await tx.retireDoc(token, key);
}

export async function catalog(tx: Tx, localOnly = false) {
  const lineage = await get(tx, MuxLineageDocToken, "header");
  if (lineage.disposition === "discarded") throw new Error("Discarded branch");
  if (!localOnly && lineage.ancestry.length && !parents.has(tx)) {
    throw new Error("Call bindLineage(tx, resolver) before writing a fork");
  }
  return get(tx, CatalogToken, "catalog", {
    channels: [], artifacts: [], active: [], stages: [], cursors: [], deferred: [], barrierCount: 0,
  });
}
export function saveCatalog(tx: Tx, index: Catalog) {
  return put(tx, CatalogToken, "catalog", index);
}
