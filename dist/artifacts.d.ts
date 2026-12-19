import type { Tx } from "@earendil-works/pi-durable";
import { type MuxArtifactAction, type MuxArtifactDoc, type MuxArtifactResult } from "./schemas.ts";
export declare function requireSignOff(artifact: MuxArtifactDoc, seatIds: readonly string[]): {
    ok: boolean;
    missing: string[];
};
export declare function requireLocked(artifact: MuxArtifactDoc): {
    ok: boolean;
    lockedBy?: string;
};
export declare function mutateMuxArtifact(tx: Tx, action: MuxArtifactAction): Promise<MuxArtifactResult>;
//# sourceMappingURL=artifacts.d.ts.map