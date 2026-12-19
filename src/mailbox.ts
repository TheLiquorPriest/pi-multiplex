import { BACKGROUND_CONTEXT, awaitWithContext, withAbortSignal } from "@earendil-works/chord/context";
import type { InputSubmissionDraft, Session, Tx } from "@earendil-works/pi-durable";
import { advance, messageOf } from "./barriers.ts";
import {
  MuxChannelDocFamily as Channels, MuxMessageDocFamily as Messages,
  MuxSeatsDocToken as Seats, MuxStageDocFamily as Stages,
} from "./docs.ts";
import { canSeatObserveChannel, canSeatObserveMessage } from "./membrane.ts";
import { catalog, get, inherited, put, saveCatalog, validate } from "./persistence.ts";
import {
  DrainStageOptionsSchema, MapParallelOptionsSchema, PostChannelMessageOptionsSchema,
  type DrainStageOptions, type MapParallelOptions, type MuxMessageDoc,
  type PostChannelMessageOptions, type PostChannelMessageResult, type SeatTurnPark,
} from "./schemas.ts";
import { channelOf, parkSeatTurn, roster, seatOf } from "./seats.ts";

export { registerSeat, updateSeatStatus, parkSeatTurn, createChannel, addChannelMember, removeChannelMember } from "./seats.ts";
export { waitForMessages, reportSeatFault } from "./barriers.ts";

export async function postChannelMessage(tx: Tx, input: PostChannelMessageOptions): Promise<PostChannelMessageResult> {
  const { deliverSignal, wakeConversation, ...wire } = input;
  const { now = Date.now(), ...data } = validate(PostChannelMessageOptionsSchema, wire);
  const { channelId, fromSeatId, delivery, stage } = data;
  if (delivery === "staged" ? !stage : stage !== undefined) throw new Error("Invalid delivery stage");
  const index = await catalog(tx);
  const doc = await roster(tx);
  const channel = await channelOf(tx, channelId);
  const sender = seatOf(doc, fromSeatId);
  if (!canSeatObserveChannel(sender, channel)) throw new Error("No channel access");
  const recipients = (data.toSeatIds ?? channel.members).filter(id => {
    if (id === fromSeatId) return false;
    const allowed = canSeatObserveChannel(seatOf(doc, id), channel);
    if (!allowed && data.toSeatIds) throw new Error("Invalid recipient");
    return allowed;
  });
  const seq = ++channel.headMsgSeq, key = `${channelId}:${seq}`;
  const message = await put(tx, Messages, key, { ...data, seq, createdAt: now });
  await put(tx, Channels, channel.id, channel);
  const turns: SeatTurnPark[] = [];
  const admissions: PostChannelMessageResult["admissions"] = [];
  if (stage) {
    for (const seatId of recipients) {
      const queueKey = `${stage}:${seatId}`;
      const queue = await get(tx, Stages, queueKey, await inherited(tx, Stages, queueKey) ??
        { stage, seatId, pendingMessageKeys: [], updatedAt: now });
      queue.pendingMessageKeys.push(key);
      queue.updatedAt = now;
      await put(tx, Stages, queueKey, queue);
      if (!index.stages.includes(queueKey)) index.stages.push(queueKey);
    }
    await saveCatalog(tx, index);
  } else {
    // An explicit mailbox wait is independent of unsolicited conversation admission.
    const finished = await advance(tx, index, doc, now, [{ message, recipients }]);
    await put(tx, Seats, "roster", doc);
    await saveCatalog(tx, index);
    if (delivery === "passive") return { message, turns, admissions };
    for (const id of recipients) {
      const seat = seatOf(doc, id);
      if (seat.status === "faulted") continue;
      if (seat.kind === "pi_agent") {
        if (delivery === "steer" && seat.status !== "running") continue;
        const submission: InputSubmissionDraft = {
          type: "input", requestId: JSON.stringify(["mux", channelId, seq, id]),
          content: typeof message.payload === "string" ? message.payload : JSON.stringify(message.payload),
          entry: { kind: "mux.message", data: message }, onAbort: "keep",
          ...(delivery === "steer" && { whenBusy: "steer", whenIdle: "reject" } as const),
        } as const;
        admissions.push({ seatId: id, input: submission });
        await wakeConversation?.(seat, message, tx, submission);
      } else if (!finished.some(b => b.waitingSeatId === id && b.status === "satisfied")) {
        const park = await parkSeatTurn(tx, {
          targetSeatId: id, kind: "turn_input", prompt: message.payload, metadata: { channelId, seq }, now,
        });
        turns.push(park);
        await deliverSignal?.(seat, park, tx);
      }
    }
  }
  return { message, turns, admissions };
}

export async function drainStage(sessionOrTx: Session | Tx, options: DrainStageOptions): Promise<MuxMessageDoc[]> {
  const { ctx = BACKGROUND_CONTEXT, ...wire } = options;
  if ("commit" in sessionOrTx) return sessionOrTx.commit(tx => drainStage(tx, wire), ctx);
  const tx = sessionOrTx;
  const { stage, seatIds, now = Date.now() } = validate(DrainStageOptionsSchema, wire);
  const index = await catalog(tx);
  const doc = await roster(tx);
  const deliveries = new Map<string, { message: MuxMessageDoc; recipients: string[] }>();
  for (const seatId of seatIds ?? Object.keys(doc.seats)) {
    const key = `${stage}:${seatId}`;
    const queue = index.stages.includes(key) ? await get(tx, Stages, key) : await inherited(tx, Stages, key);
    if (!queue?.pendingMessageKeys.length) continue;
    const seat = seatOf(doc, seatId);
    for (const messageKey of queue.pendingMessageKeys) {
      const event = deliveries.get(messageKey) ?? { message: await messageOf(tx, messageKey), recipients: [] };
      const channel = await channelOf(tx, event.message.channelId);
      if (canSeatObserveChannel(seat, channel) && canSeatObserveMessage(seat, event.message)) {
        event.recipients.push(seatId);
        deliveries.set(messageKey, event);
      }
    }
    queue.pendingMessageKeys = [];
    queue.updatedAt = now;
    await put(tx, Stages, key, queue);
    if (!index.stages.includes(key)) index.stages.push(key);
  }
  await advance(tx, index, doc, now, [...deliveries.values()]);
  await saveCatalog(tx, index);
  await put(tx, Seats, "roster", doc);
  return [...deliveries.values()].map(({ message, recipients }) => ({ ...message, toSeatIds: recipients }));
}

export async function mapParallel<T, R>(
  items: readonly T[], fn: (item: T, index: number, signal: AbortSignal) => Promise<R>,
  { maxConcurrency, signal }: MapParallelOptions,
): Promise<R[]> {
  validate(MapParallelOptionsSchema, { maxConcurrency });
  const stop = new AbortController();
  const cancel = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const result = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      cancel.throwIfAborted();
      const index = next++;
      try {
        result[index] = await fn(items[index], index, cancel);
      } catch (error) {
        stop.abort(error);
        throw error;
      }
    }
  }
  cancel.throwIfAborted();
  const tasks = Array.from({ length: Math.min(items.length, maxConcurrency) }, worker);
  await awaitWithContext(Promise.all(tasks), withAbortSignal(cancel, BACKGROUND_CONTEXT));
  return result;
}
