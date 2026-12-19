import type { Session, Tx } from "@earendil-works/pi-durable";
import { type DrainStageOptions, type MapParallelOptions, type MuxMessageDoc, type PostChannelMessageOptions, type PostChannelMessageResult } from "./schemas.ts";
export { registerSeat, updateSeatStatus, parkSeatTurn, createChannel, addChannelMember, removeChannelMember } from "./seats.ts";
export { waitForMessages, reportSeatFault } from "./barriers.ts";
export declare function postChannelMessage(tx: Tx, input: PostChannelMessageOptions): Promise<PostChannelMessageResult>;
export declare function drainStage(sessionOrTx: Session | Tx, options: DrainStageOptions): Promise<MuxMessageDoc[]>;
export declare function mapParallel<T, R>(items: readonly T[], fn: (item: T, index: number, signal: AbortSignal) => Promise<R>, { maxConcurrency, signal }: MapParallelOptions): Promise<R[]>;
//# sourceMappingURL=mailbox.d.ts.map