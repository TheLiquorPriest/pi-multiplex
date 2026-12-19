import type { MuxSeatRecord, MuxMembraneSpec, MuxChannelDoc, MuxMessageDoc, MuxProjector } from "./schemas.ts";
export declare function canSeatObserve(seat: MuxSeatRecord, membrane: MuxMembraneSpec): boolean;
export declare function projectPayload<T>(payload: T, viewerSeat: MuxSeatRecord, projector?: MuxProjector<T>): T | null;
export declare function canSeatObserveChannel(seat: MuxSeatRecord, channel: MuxChannelDoc): boolean;
export declare function canSeatObserveMessage(seat: MuxSeatRecord, message: MuxMessageDoc): boolean;
//# sourceMappingURL=membrane.d.ts.map