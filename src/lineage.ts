import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { createSession, MemoryStorage, type JsonObject, type Storage, type TaskId, type Tx } from "@earendil-works/pi-durable";
import { equal } from "@earendil-works/pi-schema";
import {
  MuxArtifactDocFamily as Artifacts, MuxArtifactPartDocFamily as Parts, MuxBarrierDocFamily as Barriers,
  MuxChannelDocFamily, MuxCursorDocFamily as Cursors, MuxLineageDocToken as Lineage, MuxMessageDocFamily,
  MuxSeatsDocToken as Seats, MuxStageDocFamily, SeatFaultSignal, type MuxFamily,
} from "./docs.ts";
import {
  ArtifactBase, barrierKeys, byKind, catalog, Deferred, get, inherited, lookup, put, resolved, retire, saveCatalog,
  slices, snapshotPath, storageFor, validate,
  type MuxAddress, type StorageResolver,
} from "./persistence.ts";
import {
  CompactLineageOptionsSchema, type CompactLineageOptions, ForkSessionLineageOptionsSchema, InitSessionLineageOptionsSchema,
  MuxArtifactViewSchema, PromoteArtifactsOptionsSchema, type ForkSessionLineageOptions,
  type InitSessionLineageOptions, type MuxArtifactView, type MuxLineageDoc, type PromoteArtifactsOptions,
} from "./schemas.ts";

export { bindLineage, type MuxAddress, type StorageResolver } from "./persistence.ts";

async function initialize(tx: Tx, header: MuxLineageDoc) {
  const doc = await get(tx, Lineage, "header", Lineage.parse(header));
  if (!equal(doc, header)) throw new Error("Lineage already initialized");
  return doc;
}
export function initSessionLineage(tx: Tx, input: InitSessionLineageOptions) {
  const { now = Date.now(), disposition = "live", ...fields } = validate(InitSessionLineageOptionsSchema, input);
  return initialize(tx, { ...fields, disposition, createdAt: now, ancestry: [] });
}

export function forkSessionLineage(tx: Tx, input: ForkSessionLineageOptions) {
  const { now = Date.now(), disposition = "rehearsal", parentAncestry, ...fields } =
    validate(ForkSessionLineageOptionsSchema, input);
  const ancestry = [...parentAncestry, { sessionId: input.parentSessionId, maxSeq: input.forkSeq }];
  if (new Set([input.sessionId, ...ancestry.map(a => a.sessionId)]).size !== ancestry.length + 1) {
    throw new Error("Cyclic session lineage");
  }
  return initialize(tx, { ...fields, disposition, createdAt: now, ancestry });
}

const families = [Lineage, Seats, MuxChannelDocFamily, MuxMessageDocFamily, Cursors,
  MuxStageDocFamily, Artifacts, Parts, Barriers];
function parse(kind: string, data: JsonObject): JsonObject {
  const token = families.find(t => t.definition.kind === kind);
  if (!token) throw new Error(`Unknown multiplex document kind ${kind}`);
  return token.parse(data);
}

export async function resolveLineageDocument<T extends JsonObject = JsonObject>(
  source: StorageResolver, lineage: MuxLineageDoc, address: MuxAddress, ctx = BACKGROUND_CONTEXT,
): Promise<T | undefined> {
  if (lineage.disposition === "discarded" && ["mux.barrier", "mux.cursor"].includes(address.kind)) return undefined;
  const value = await lookup(source, slices(lineage), address, ctx);
  return value && parse(address.kind, value) as T;
}

export async function resolveLineageDocumentsByKind<T extends JsonObject = JsonObject>(
  source: StorageResolver, lineage: MuxLineageDoc, kind: string, ctx = BACKGROUND_CONTEXT,
): Promise<T[]> {
  if (lineage.disposition === "discarded" && ["mux.barrier", "mux.cursor"].includes(kind)) return [];
  const values = await byKind(source, slices(lineage), kind, ctx);
  return [...values.values()].map(value => parse(kind, value) as T);
}

async function checkpointStore(source: StorageResolver, id: string, owner: Storage, options: CompactLineageOptions) {
  let base = typeof source === "function" ? source(id) : "get" in source ? source.get(id) : undefined;
  if (!base && options.createStorage) base = await options.createStorage(id);
  if (!base && source instanceof Map && owner.constructor === MemoryStorage) {
    base = new MemoryStorage();
    source.set(id, base);
  }
  if (!base || base === owner || storageFor(source, id) !== base) throw new Error("Register a fresh checkpoint store");
  return base;
}

/** Snapshot effective documents and keep the current branch as its mutable overlay. */
export async function compactLineageBase(
  source: StorageResolver, sessionId: string, ctx: Context = BACKGROUND_CONTEXT, options: CompactLineageOptions = {},
) {
  const { session, createStorage, ...wire } = options;
  validate(CompactLineageOptionsSchema, wire);
  const { doc, path } = await snapshotPath(source, sessionId, ctx);
  if (!options.force && doc.ancestry.length <= 8) return doc;
  const id = options.baseCheckpointSessionId ?? `checkpoint-${crypto.randomUUID()}`;
  const owner = storageFor(source, sessionId);
  const base = await checkpointStore(source, id, owner, options);
  const scope = { kind: "session" } as const;
  if ((await base.scanDocuments({ scope, at: "current" }, 1, undefined, ctx)).items.length) {
    throw new Error("Checkpoint store is not empty");
  }
  // Only publish the new address once its entire snapshot is durable.
  const writer = createSession(base, { documentRetentionMs: 0 });
  await writer.commit(async tx => {
    await initSessionLineage(tx, { sessionId: id, disposition: doc.disposition });
    for (const token of families) {
      if (token === Lineage) continue;
      const data = await byKind(source, path, token.definition.kind, ctx);
      for (const [key, value] of data) await put(tx, token as MuxFamily<JsonObject>, key, token.parse(value));
    }
    const cursors = await byKind(source, path, Cursors.definition.kind, ctx);
    for (const key of cursors.keys()) {
      const value = await resolved(source, path, Deferred, `deferred:${key}`, ctx);
      if (value?.keys.length) await put(tx, Deferred, `deferred:${key}`, value);
    }
  }, ctx);
  const stamp = await base.findDocument({ scope, kind: "mux.lineage", key: "header" }, "current", ctx);
  if (!stamp) throw new Error("Missing checkpoint receipt");
  const branch = session ?? createSession(owner, { documentRetentionMs: 0 });
  return branch.commit(async tx => {
    const current = await get(tx, Lineage, "header");
    if (!equal(current, doc)) throw new Error("Branch changed during compaction");
    return put(tx, Lineage, "header", {
      ...doc, ancestry: [{ sessionId: id, maxSeq: stamp.createdAt }], baseCheckpointSessionId: id,
    });
  }, ctx);
}

export async function promoteArtifacts(source: StorageResolver, toTx: Tx, options: PromoteArtifactsOptions) {
  const { ctx = BACKGROUND_CONTEXT, transform, ...wire } = options;
  const { fromSessionId, toSessionId, artifactIds, now = Date.now() } = validate(PromoteArtifactsOptionsSchema, wire);
  const { doc: from, path } = await snapshotPath(source, fromSessionId, ctx);
  const to = await get(toTx, Lineage, "header");
  if (to.sessionId !== toSessionId || from.sessionId === toSessionId || from.disposition === "discarded") {
    throw new Error("Invalid promotion");
  }
  const index = await catalog(toTx);
  const promoted: MuxArtifactView[] = [];
  for (const id of artifactIds) {
    const artifact = await resolved(source, path, Artifacts, id, ctx);
    if (!artifact) throw new Error(`Missing artifact ${id}`);
    const parts = await Promise.all(artifact.partOrder.map(async partId => {
      const part = await resolved(source, path, Parts, `${id}:${partId}`, ctx);
      if (!part) throw new Error(`Missing part ${partId}`);
      return part;
    }));
    const input = { ...artifact, parts };
    const view = validate(MuxArtifactViewSchema, transform ? transform(input) : input);
    if (view.id !== id || !equal(view.partOrder, view.parts.map(p => p.partId)) ||
        view.parts.some(p => p.artifactId !== id)) throw new Error("Promotion changed artifact identity");
    const target = index.artifacts.includes(id) ? await get(toTx, Artifacts, id) : await inherited(toTx, Artifacts, id);
    if (target) {
      const original = await resolved(source, path.slice(-1), ArtifactBase, `base:${id}`, ctx)
        ?? await resolved(source, from.ancestry, Artifacts, id, ctx);
      if (!equal(original, target)) throw new Error("conflict_revision");
      view.revision = Math.max(view.revision, target.revision + 1);
      for (const part of view.parts) {
        if (target.partOrder.includes(part.partId)) {
          const key = `${id}:${part.partId}`;
          const old = await get(toTx, Parts, key, await inherited(toTx, Parts, key));
          if (!equal(part, old)) part.revision = Math.max(part.revision, old.revision + 1);
        }
      }
    }
    promoted.push({ ...view, updatedAt: now, parts: view.parts.map(p => ({ ...p, updatedAt: now })) });
  }
  for (const { parts, ...artifact } of promoted) {
    const { id } = artifact;
    await put(toTx, Artifacts, id, artifact);
    for (const part of parts) await put(toTx, Parts, `${id}:${part.partId}`, part);
    if (!index.artifacts.includes(id)) index.artifacts.push(id);
  }
  await saveCatalog(toTx, index);
  return promoted;
}

export async function discardBranch(tx: Tx, sessionId: string, now = Date.now()) {
  const doc = await get(tx, Lineage, "header");
  if (doc.sessionId !== sessionId) throw new Error("Session mismatch");
  if (doc.disposition === "discarded") return doc;
  const index = await catalog(tx, true);
  for (const key of index.cursors) await retire(tx, Cursors, key);
  for (const key of index.deferred) await retire(tx, Deferred, `deferred:${key}`);
  const active = await Promise.all(index.active.map(key => get(tx, Barriers, key)));
  for await (const key of barrierKeys(tx, index)) {
    await retire(tx, Barriers, key);
  }
  await Promise.all(active.map(b => b.taskId && tx.signal(b.taskId as TaskId, SeatFaultSignal, b.signalKey, {
    seatId: b.waitingSeatId, code: "cancelled", at: now, message: "Branch discarded", retryable: false,
  })));
  if (index.barrierCount) {
    const seats = await get(tx, Seats, "roster");
    for (const seat of Object.values(seats.seats)) if (seat.status === "parked") seat.status = "idle";
    await put(tx, Seats, "roster", seats);
  }
  await saveCatalog(tx, { ...index, cursors: [], deferred: [], active: [], barrierCount: 0, discardedAt: now });
  return put(tx, Lineage, "header", { ...doc, disposition: "discarded" });
}
