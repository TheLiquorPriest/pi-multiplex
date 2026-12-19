import { type Context } from "@earendil-works/chord/context";
import { type DocumentAddress, type DocumentPoint, type DocumentRecord, type JsonObject, type Storage, type Tx } from "@earendil-works/pi-durable";
import { type Schema, type Static } from "@earendil-works/pi-schema";
import { type MuxFamily } from "./docs.ts";
import { type MuxLineageDoc } from "./schemas.ts";
export type StorageResolver = Storage | ReadonlyMap<string, Storage> | ((sessionId: string) => Storage | undefined);
export type MuxAddress = Pick<DocumentAddress, "kind" | "key"> & {
    scope?: {
        kind: "session";
    };
};
type Slice = {
    sessionId: string;
    maxSeq: number;
};
declare const catalogSchema: Schema<{
    channels: string[];
    artifacts: string[];
    active: string[];
    cursors: string[];
    stages: string[];
    deferred: string[];
    barrierCount: number;
    discardedAt?: number | undefined;
}>;
export type Catalog = Static<typeof catalogSchema>;
export declare const CatalogToken: MuxFamily<{
    channels: string[];
    artifacts: string[];
    active: string[];
    cursors: string[];
    stages: string[];
    deferred: string[];
    barrierCount: number;
    discardedAt?: number | undefined;
}>;
export declare const Deferred: MuxFamily<{
    keys: string[];
}>;
export declare const ArtifactBase: MuxFamily<{
    id: string;
    kind: string;
    revision: number;
    locked: boolean;
    lockedBy?: string | undefined;
    signOffs: string[];
    releasedThroughPart?: string | undefined;
    partOrder: string[];
    membrane: {
        allowSeats?: string[] | undefined;
        denySeats?: string[] | undefined;
        requireCapabilities?: string[] | undefined;
        archetype?: "backstage" | "private" | "public" | "ruling" | undefined;
    };
    updatedAt: number;
}>;
export declare function indexBarrier(tx: Tx, index: Catalog, id: string): Promise<void>;
export declare function barrierKeys(tx: Tx, index: Catalog): AsyncGenerator<string, void, unknown>;
export declare const Audit: MuxFamily<{
    reason: string;
    at: number;
    seatId?: string | undefined;
    artifactId: string;
    revision: number;
}>;
export declare function validate<S extends Schema>(schema: S, input: unknown): Static<S>;
export declare function storageFor(source: StorageResolver, id: string): Storage;
export declare function point(maxSeq: number): DocumentPoint;
export declare function slices(lineage: MuxLineageDoc): Slice[];
export declare function valueAt(storage: Storage, record: DocumentRecord, at: DocumentPoint, ctx: Context): Promise<JsonObject | undefined>;
export declare function lookup(source: StorageResolver, path: readonly Slice[], address: MuxAddress, ctx: Context): Promise<JsonObject | undefined>;
export declare function byKind(source: StorageResolver, path: readonly Slice[], kind: string, ctx: Context): Promise<Map<string, JsonObject>>;
export declare function snapshotPath(source: StorageResolver, id: string, ctx: Context): Promise<{
    doc: {
        sessionId: string;
        parentSessionId?: string | undefined;
        forkSeq?: number | undefined;
        ancestry: {
            sessionId: string;
            maxSeq: number;
        }[];
        disposition: "discarded" | "live" | "promoted" | "rehearsal";
        label?: string | undefined;
        baseCheckpointSessionId?: string | undefined;
        createdAt: number;
    };
    path: {
        sessionId: string;
        maxSeq: number;
    }[];
}>;
export declare function resolved<T extends JsonObject>(source: StorageResolver, path: readonly Slice[], token: MuxFamily<T>, key: string, ctx: Context): Promise<T | undefined>;
/** Attach the immutable parent slices once at the start of a child write transaction. */
export declare function bindLineage(tx: Tx, source: StorageResolver, ctx?: Context): Promise<{
    sessionId: string;
    parentSessionId?: string | undefined;
    forkSeq?: number | undefined;
    ancestry: {
        sessionId: string;
        maxSeq: number;
    }[];
    disposition: "discarded" | "live" | "promoted" | "rehearsal";
    label?: string | undefined;
    baseCheckpointSessionId?: string | undefined;
    createdAt: number;
}>;
export declare function inherited<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string): Promise<T | undefined>;
export declare function get<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string, seed?: T): Promise<T>;
export declare function put<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string, input: NoInfer<T>): Promise<T>;
export declare function retire<T extends JsonObject>(tx: Tx, token: MuxFamily<T>, key: string): Promise<void>;
export declare function catalog(tx: Tx, localOnly?: boolean): Promise<{
    channels: string[];
    artifacts: string[];
    active: string[];
    cursors: string[];
    stages: string[];
    deferred: string[];
    barrierCount: number;
    discardedAt?: number | undefined;
}>;
export declare function saveCatalog(tx: Tx, index: Catalog): Promise<{
    channels: string[];
    artifacts: string[];
    active: string[];
    cursors: string[];
    stages: string[];
    deferred: string[];
    barrierCount: number;
    discardedAt?: number | undefined;
}>;
export {};
//# sourceMappingURL=persistence.d.ts.map