import { type Context } from "@earendil-works/chord/context";
import { type JsonObject, type Tx } from "@earendil-works/pi-durable";
import { type MuxAddress, type StorageResolver } from "./persistence.ts";
import { type CompactLineageOptions, type ForkSessionLineageOptions, type InitSessionLineageOptions, type MuxLineageDoc, type PromoteArtifactsOptions } from "./schemas.ts";
export { bindLineage, type MuxAddress, type StorageResolver } from "./persistence.ts";
export declare function initSessionLineage(tx: Tx, input: InitSessionLineageOptions): Promise<{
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
export declare function forkSessionLineage(tx: Tx, input: ForkSessionLineageOptions): Promise<{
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
export declare function resolveLineageDocument<T extends JsonObject = JsonObject>(source: StorageResolver, lineage: MuxLineageDoc, address: MuxAddress, ctx?: Context): Promise<T | undefined>;
export declare function resolveLineageDocumentsByKind<T extends JsonObject = JsonObject>(source: StorageResolver, lineage: MuxLineageDoc, kind: string, ctx?: Context): Promise<T[]>;
/** Snapshot effective documents and keep the current branch as its mutable overlay. */
export declare function compactLineageBase(source: StorageResolver, sessionId: string, ctx?: Context, options?: CompactLineageOptions): Promise<{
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
export declare function promoteArtifacts(source: StorageResolver, toTx: Tx, options: PromoteArtifactsOptions): Promise<{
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
    parts: {
        artifactId: string;
        partId: string;
        revision: number;
        content: string;
        metadata?: Record<string, import("@earendil-works/chord/json").JsonValue> | undefined;
        authorSeatId: string;
        updatedAt: number;
    }[];
}[]>;
export declare function discardBranch(tx: Tx, sessionId: string, now?: number): Promise<{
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
//# sourceMappingURL=lineage.d.ts.map