import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  MuxArtifactPartDocFamily as Parts, MuxBarrierDocFamily as Barriers, MuxMessageDocFamily as Messages,
  MuxSeatsDocToken as Seats, MuxArtifactDocFamily as Artifacts, MuxChannelDocFamily as Channels,
  MuxStageDocFamily as Stages,
} from "./docs.ts";
import { canSeatObserve, canSeatObserveChannel, canSeatObserveMessage, projectPayload } from "./membrane.ts";
import { byKind, CatalogToken, resolved, slices, snapshotPath, validate, type StorageResolver } from "./persistence.ts";
import {
  MuxArtifactViewSchema, ReadMultiplexViewOptionsSchema, type MuxArtifactView,
  type MuxChannelDoc, type MuxMessageDoc, type MuxSeatRecord, type ReadMultiplexViewOptions, type ReadMultiplexViewResult,
} from "./schemas.ts";

export type { ReadMultiplexViewOptions, ReadMultiplexViewResult } from "./schemas.ts";

type View = ReadMultiplexViewResult;
function summarize({ seats, artifacts, activeBarriers }: Omit<View, "coordinationSummary">) {
  const names = new Map(seats.map(s => [s.id, s.name]));
  const label = (id: string) => {
    const name = names.get(id) ?? id;
    return name.startsWith("Seat ") ? name : `Seat ${name}`;
  };
  const summary = activeBarriers.map(b =>
    `${label(b.waitingSeatId)} waiting on ${b.targetSeatIds.map(label).join(" & ")} (${b.satisfiedBy.length}/${b.targetSeatIds.length} answered)`);
  for (const seat of seats) {
    if (seat.status === "faulted") summary.push(`${label(seat.id)} paused (${seat.lastFault?.code.replaceAll("_", " ") ?? "fault"})`);
    if (seat.status === "running") summary.push(`${label(seat.id)} running`);
    if (seat.status === "parked" && !activeBarriers.some(b => b.waitingSeatId === seat.id)) {
      summary.push(`${label(seat.id)} waiting for input`);
    }
  }
  for (const artifact of artifacts) {
    if (artifact.locked) summary.push(`Artifact '${artifact.id}' locked${artifact.lockedBy ? " by " + label(artifact.lockedBy) : ""}`);
  }
  if (!summary.length) summary.push("All seats idle");
  return summary.map(line => line.replaceAll(/mux\.wait:[^\s]*/g, "wait"));
}

async function pageMessages(
  source: StorageResolver, path: ReturnType<typeof slices>, channel: MuxChannelDoc,
  viewer: MuxSeatRecord, options: ReadMultiplexViewOptions, limit: number,
) {
  const { ctx = BACKGROUND_CONTEXT, beforeSeq, projector } = options;
  let end = Math.min(channel.headMsgSeq, (beforeSeq ?? Infinity) - 1);
  const result: MuxMessageDoc[] = [];
  const pending = new Map<string, Set<string>>();
  while (end > 0 && result.length < limit) {
    const size = Math.min(32, limit - result.length, end);
    const page = await Promise.all(Array.from({ length: size }, (_, i) =>
      resolved(source, path, Messages, `${channel.id}:${end - i}`, ctx)));
    for (const message of page) {
      if (!message || !canSeatObserveMessage(viewer, message)) continue;
      if (message.delivery === "staged" && message.fromSeatId !== viewer.id && message.stage) {
        if (!pending.has(message.stage)) {
          const queue = await resolved(source, path, Stages, `${message.stage}:${viewer.id}`, ctx);
          pending.set(message.stage, new Set(queue?.pendingMessageKeys));
        }
        if (pending.get(message.stage)!.has(`${message.channelId}:${message.seq}`)) continue;
      }
      const item = projectPayload<MuxMessageDoc | MuxArtifactView>(message, viewer, projector);
      if (item !== null) result.push(Messages.parse(item));
    }
    end -= size;
  }
  // A page advances from its oldest item. Compact gaps *within* that page,
  // keeping its lower continuation boundary usable as the next beforeSeq.
  return result.map((message, i) => ({ ...message, seq: end + result.length - i }));
}

export async function readMultiplexView(source: StorageResolver, options: ReadMultiplexViewOptions): Promise<View> {
  const { ctx = BACKGROUND_CONTEXT, projector, ...wire } = options;
  const { sessionId, viewerSeatId, channelId, limit = 50 } = validate(ReadMultiplexViewOptionsSchema, wire);
  const { path } = await snapshotPath(source, sessionId, ctx);
  const [channels, docs, index, roster] = await Promise.all([
    channelId ? resolved(source, path, Channels, channelId, ctx).then(c => c ? [c] : [])
      : byKind(source, path, "mux.channel", ctx).then(rows => [...rows.values()].map(Channels.parse)),
    byKind(source, path, "mux.artifact", ctx).then(rows => [...rows.values()].map(Artifacts.parse)),
    resolved(source, path.slice(-1), CatalogToken, "catalog", ctx),
    resolved(source, path, Seats, "roster", ctx),
  ]);
  if (!roster || !Object.hasOwn(roster.seats, viewerSeatId)) throw new Error("Unknown viewer");
  const viewer = roster.seats[viewerSeatId];
  const visibleChannels = channels.filter(c => canSeatObserveChannel(viewer, c) && (!channelId || channelId === c.id));
  const visibleSeats = new Set([viewerSeatId, ...visibleChannels.flatMap(c => c.members)]);
  const visible = docs.filter(doc => canSeatObserve(viewer, doc.membrane));
  const [pages, projected, pending] = await Promise.all([
    Promise.all(visibleChannels.map(c => pageMessages(source, path, c, viewer, options, limit))),
    Promise.all(visible.map(async artifact => {
      const parts = await Promise.all(artifact.partOrder.map(async key => {
        const part = await resolved(source, path, Parts, `${artifact.id}:${key}`, ctx);
        if (!part || part.artifactId !== artifact.id || part.partId !== key) throw new Error("Missing artifact part");
        return part;
      }));
      const item = projectPayload<MuxMessageDoc | MuxArtifactView>({ ...artifact, parts }, viewer, projector);
      return item === null ? null : validate(MuxArtifactViewSchema, item);
    })),
    Promise.all((index?.active ?? []).map(key => resolved(source, path, Barriers, key, ctx))),
  ]);
  const activeBarriers: View["activeBarriers"] = [];
  for (const b of pending) {
    if (!b || b.status !== "waiting" || (b.deadlineAt !== undefined && b.deadlineAt <= Date.now())) continue;
    if (!visibleChannels.some(c => c.id === b.channelId) ||
        (b.waitingSeatId !== viewerSeatId && !b.targetSeatIds.includes(viewerSeatId))) continue;
    const { taskId, signalKey, id, ...state } = b;
    activeBarriers.push(state);
  }
  const seats = Object.values(roster.seats).filter(s => visibleSeats.has(s.id)).map(seat => {
    // A park in a different room must not announce a hidden request.
    const { conversationId, toolAllowlist, ...publicSeat } = seat;
    const visible = seat.id === viewerSeatId ? seat : publicSeat;
    if (seat.status === "parked" && !activeBarriers.some(b => b.waitingSeatId === seat.id) &&
        (seat.id !== viewerSeatId || pending.some(b => b?.waitingSeatId === seat.id))) {
      visible.status = "idle";
    }
    return visible;
  });
  const messages = pages.flat().sort((a, b) => b.createdAt - a.createdAt || b.seq - a.seq).slice(0, limit).reverse();
  // Never publish the persisted high-water mark of a channel containing hidden messages.
  for (const channel of visibleChannels) channel.headMsgSeq = messages.reduce((n, m) => m.channelId === channel.id ? Math.max(n, m.seq) : n, 0);
  const artifacts = projected.filter(artifact => artifact !== null);
  const view = { seats, visibleChannels, messages, artifacts, activeBarriers };
  return { ...view, coordinationSummary: summarize(view) };
}
