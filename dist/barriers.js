import { MuxBarrierDocFamily as Barriers, MuxCursorDocFamily as Cursors, MuxMessageDocFamily as Messages, MuxSeatsDocToken as Seats, MuxStageDocFamily as Stages, MuxWaitSignal, SeatFaultSignal, } from "./docs.js";
import { canSeatObserveChannel, canSeatObserveMessage } from "./membrane.js";
import { catalog, Deferred, get, indexBarrier, inherited, put, saveCatalog, validate } from "./persistence.js";
import { SeatFaultRecordSchema, WaitForMessagesOptionsSchema, } from "./schemas.js";
import { channelOf, roster, seatOf } from "./seats.js";
function required(mode, targets) {
    return mode.kind === "any" ? 1 : mode.kind === "all" ? targets.length : mode.count;
}
function impossible(b) {
    const possible = b.targetSeatIds.filter(id => b.satisfiedBy.includes(id) || !Object.hasOwn(b.faults, id));
    return possible.length < required(b.mode, b.targetSeatIds);
}
export async function messageOf(tx, key) {
    return await inherited(tx, Messages, key) ?? get(tx, Messages, key);
}
/** Stage every signal read together before Pi turns any delivery into a task write. */
export async function advance(tx, index, seats, now, events) {
    const finished = [];
    const live = [];
    const parked = new Set();
    const signals = [];
    for (const key of index.active) {
        const b = await get(tx, Barriers, key);
        if (b.deadlineAt !== undefined && b.deadlineAt <= now)
            b.status = "timed_out";
        for (const event of events) {
            if (b.status !== "waiting")
                break;
            const task = b.taskId;
            if ("fault" in event) {
                const { fault } = event;
                if (!b.targetSeatIds.includes(fault.seatId))
                    continue;
                b.faults[fault.seatId] = fault;
                if (impossible(b)) {
                    b.status = "faulted";
                    if (task)
                        signals.push(() => tx.signal(task, SeatFaultSignal, b.signalKey, fault));
                }
            }
            else {
                const { message: m, recipients } = event;
                if (m.channelId !== b.channelId || !b.targetSeatIds.includes(m.fromSeatId) ||
                    !recipients.includes(b.waitingSeatId) || b.satisfiedBy.includes(m.fromSeatId))
                    continue;
                b.satisfiedBy.push(m.fromSeatId);
                if (b.satisfiedBy.length >= required(b.mode, b.targetSeatIds)) {
                    b.status = "satisfied";
                    if (task)
                        signals.push(() => tx.signal(task, MuxWaitSignal, b.signalKey, {
                            barrierId: b.id, channelId: m.channelId, seq: m.seq, satisfiedBy: b.satisfiedBy,
                        }));
                }
            }
        }
        await put(tx, Barriers, key, b);
        if (b.status === "waiting") {
            live.push(key);
            parked.add(b.waitingSeatId);
        }
        else
            finished.push(b);
    }
    for (const b of finished) {
        const seat = seatOf(seats, b.waitingSeatId);
        if (!parked.has(seat.id) && seat.status === "parked")
            seat.status = "idle";
    }
    index.active = live;
    const results = await Promise.all(signals.map(signal => signal()));
    if (results.includes("invalid"))
        throw new Error("Rejected multiplex signal");
    return finished;
}
export async function reportSeatFault(tx, fault) {
    validate(SeatFaultRecordSchema, fault);
    const index = await catalog(tx);
    const doc = await roster(tx);
    const seat = seatOf(doc, fault.seatId);
    seat.status = "faulted";
    seat.lastFault = fault;
    const finished = await advance(tx, index, doc, fault.at, [{ fault }]);
    await put(tx, Seats, "roster", doc);
    await saveCatalog(tx, index);
    return finished.filter(b => b.status === "faulted");
}
export async function waitForMessages(tx, input) {
    const { seatId, channelId, fromSeats, mode, taskId, timeoutMs, now = Date.now() } = validate(WaitForMessagesOptionsSchema, input);
    const index = await catalog(tx);
    const doc = await roster(tx);
    const seat = seatOf(doc, seatId);
    const channel = await channelOf(tx, channelId);
    if (!canSeatObserveChannel(seat, channel))
        throw new Error("No channel access");
    const members = channel.members.filter(id => id !== seatId && canSeatObserveChannel(seatOf(doc, id), channel));
    const targetSeatIds = fromSeats ?? members;
    if (!targetSeatIds.length || targetSeatIds.some(id => !members.includes(id)) ||
        required(mode, targetSeatIds) > targetSeatIds.length)
        throw new RangeError("Invalid barrier targets");
    if ((await advance(tx, index, doc, now, [])).length) {
        await put(tx, Seats, "roster", doc);
        await saveCatalog(tx, index);
    }
    const key = `${seatId}:${channelId}`;
    const cursor = await get(tx, Cursors, key, await inherited(tx, Cursors, key) ??
        { seatId, channelId, lastReadSeq: 0, updatedAt: now });
    if (!index.cursors.includes(key)) {
        index.cursors.push(key);
        await saveCatalog(tx, index);
    }
    const messages = [];
    // An older staged item can become readable after a later immediate item
    // advanced the cursor. Keep just those skipped keys until actually read.
    const held = [];
    const deferredKey = `deferred:${key}`;
    const prior = index.deferred.includes(key) ? await get(tx, Deferred, deferredKey)
        : await inherited(tx, Deferred, deferredKey);
    const unread = [...(prior?.keys ?? [])];
    for (let seq = cursor.lastReadSeq + 1; seq <= channel.headMsgSeq; seq++) {
        unread.push(`${channelId}:${seq}`);
    }
    for (const messageKey of unread) {
        const m = await messageOf(tx, messageKey);
        if (!canSeatObserveMessage(seat, m))
            continue;
        if (m.delivery === "staged") {
            const key = `${m.stage}:${seatId}`;
            const queue = index.stages.includes(key) ? await get(tx, Stages, key) : await inherited(tx, Stages, key);
            if (queue?.pendingMessageKeys.includes(messageKey)) {
                held.push(messageKey);
                continue;
            }
        }
        if (targetSeatIds.includes(m.fromSeatId))
            messages.push(m);
    }
    const satisfiedBy = [...new Set(messages.map(m => m.fromSeatId))];
    if (satisfiedBy.length >= required(mode, targetSeatIds)) {
        if (held.length || prior) {
            await put(tx, Deferred, deferredKey, { keys: held });
            if (!index.deferred.includes(key)) {
                index.deferred.push(key);
                await saveCatalog(tx, index);
            }
        }
        await put(tx, Cursors, key, { seatId, channelId, lastReadSeq: channel.headMsgSeq, updatedAt: now });
        return { status: "ready", messages };
    }
    const faults = {};
    for (const id of targetSeatIds) {
        const target = seatOf(doc, id);
        if (target.status === "faulted" && target.lastFault)
            faults[id] = target.lastFault;
    }
    if (impossible({ targetSeatIds, mode, faults, satisfiedBy }))
        return { status: "faulted", faults };
    if (seat.status === "faulted")
        throw new Error("Cannot park a faulted seat");
    const n = ++doc.waitSeq;
    const id = `barrier:${n}`, signalKey = `mux.wait:${n}`;
    const deadlineAt = timeoutMs === undefined ? undefined : now + timeoutMs;
    const barrier = await put(tx, Barriers, id, {
        id, signalKey, channelId, waitingSeatId: seatId, targetSeatIds, mode, faults, satisfiedBy,
        taskId, deadlineAt, status: "waiting", createdAt: now,
    });
    seat.status = "parked";
    await indexBarrier(tx, index, id);
    await put(tx, Seats, "roster", doc);
    await saveCatalog(tx, index);
    return {
        status: "parked", barrier,
        park: {
            kind: "sleep", signals: [MuxWaitSignal.key(signalKey), SeatFaultSignal.key(signalKey)],
            ...(deadlineAt !== undefined && { until: deadlineAt }),
        },
    };
}
//# sourceMappingURL=barriers.js.map