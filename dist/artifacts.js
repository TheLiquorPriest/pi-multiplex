import { MuxArtifactDocFamily as Artifacts, MuxArtifactPartDocFamily as Parts } from "./docs.js";
import { ArtifactBase, Audit, catalog, get, inherited, put, saveCatalog, validate } from "./persistence.js";
import { MuxArtifactActionSchema, } from "./schemas.js";
export function requireSignOff(artifact, seatIds) {
    const missing = [...new Set(seatIds)].filter(id => !artifact.signOffs.includes(id));
    return { ok: !missing.length, missing };
}
export function requireLocked(artifact) {
    return artifact.locked ? { ok: true, lockedBy: artifact.lockedBy } : { ok: false };
}
const conflict = (currentRevision) => ({ ok: false, error: "conflict_revision", currentRevision });
export async function mutateMuxArtifact(tx, action) {
    validate(MuxArtifactActionSchema, action);
    const { artifactId: id, expectedRevision, now = Date.now() } = action;
    if (id.includes(":"))
        throw new Error("Artifact ID cannot contain the part delimiter");
    const index = await catalog(tx);
    const local = index.artifacts.includes(id);
    const artifact = local ? await get(tx, Artifacts, id) : await inherited(tx, Artifacts, id);
    const revision = artifact?.revision ?? 0;
    if (expectedRevision !== undefined && expectedRevision !== revision)
        return conflict(revision);
    if (action.action === "create") {
        if (artifact)
            return conflict(revision);
        const created = await put(tx, Artifacts, id, {
            id, kind: action.kind, revision: 1, locked: false, signOffs: [], partOrder: [],
            membrane: action.membrane ?? {}, updatedAt: now,
        });
        index.artifacts.push(id);
        await saveCatalog(tx, index);
        return { ok: true, artifact: created };
    }
    if (!artifact)
        return { ok: false, error: "not_found" };
    if (artifact.locked && action.action !== "amend")
        return { ok: false, error: "locked" };
    const original = local ? undefined : structuredClone(artifact);
    let part;
    const order = artifact.partOrder;
    switch (action.action) {
        case "upsertPart":
        case "editPart": {
            const { partId, expectedPartRevision } = action;
            const key = `${id}:${partId}`;
            const exists = order.includes(partId);
            if (!exists && action.action === "editPart")
                return { ok: false, error: "not_found" };
            const old = exists ? await get(tx, Parts, key, await inherited(tx, Parts, key)) : undefined;
            if (expectedPartRevision !== undefined && expectedPartRevision !== (old?.revision ?? 0)) {
                return conflict(old?.revision ?? 0);
            }
            if (action.action === "upsertPart" && (action.afterPartId !== undefined || !exists)) {
                const after = action.afterPartId;
                if (after !== undefined && (partId === after || !order.includes(after))) {
                    return { ok: false, error: "invalid_order" };
                }
                const released = artifact.releasedThroughPart ? order.indexOf(artifact.releasedThroughPart) : -1;
                if ((exists && order.indexOf(partId) <= released) || (after && order.indexOf(after) < released)) {
                    return { ok: false, error: "invalid_order" };
                }
                if (exists)
                    order.splice(order.indexOf(partId), 1);
                order.splice(after === undefined ? order.length : order.indexOf(after) + 1, 0, partId);
            }
            part = await put(tx, Parts, key, {
                ...old, artifactId: id, partId, content: action.content, authorSeatId: action.authorSeatId ?? old.authorSeatId,
                metadata: action.metadata ?? old?.metadata, revision: (old?.revision ?? 0) + 1, updatedAt: now,
            });
            artifact.signOffs = [];
            break;
        }
        case "releaseThrough":
            if (!order.includes(action.partId))
                return { ok: false, error: "not_found" };
            if (artifact.releasedThroughPart && order.indexOf(action.partId) < order.indexOf(artifact.releasedThroughPart)) {
                return { ok: false, error: "non_monotonic_release" };
            }
            artifact.releasedThroughPart = action.partId;
            break;
        case "signOff":
            if (!artifact.signOffs.includes(action.seatId))
                artifact.signOffs.push(action.seatId);
            break;
        case "lock":
            artifact.locked = true;
            artifact.lockedBy = action.seatId;
            break;
        case "amend":
            if (!artifact.locked)
                return { ok: false, error: "not_locked" };
            if (!action.reason.trim())
                throw new Error("An amendment needs a reason");
            await put(tx, Audit, `amend:${id}:${revision + 1}`, {
                reason: action.reason, at: now, artifactId: id, revision: revision + 1, seatId: action.seatId,
            });
            artifact.locked = false;
            delete artifact.lockedBy;
            artifact.signOffs = [];
            break;
    }
    artifact.updatedAt = now;
    artifact.revision++;
    if (original) {
        // Retain the exact optimistic comparison point through base compaction.
        await put(tx, ArtifactBase, `base:${id}`, original);
        index.artifacts.push(id);
        await saveCatalog(tx, index);
    }
    return { ok: true, artifact: await put(tx, Artifacts, id, artifact), ...(part && { part }) };
}
//# sourceMappingURL=artifacts.js.map