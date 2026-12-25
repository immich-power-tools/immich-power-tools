import { sql } from "drizzle-orm";
import { db } from "@/config/db";
import { appDb } from "@/db";
import { ENV } from "@/config/environment";
import { getUserHeaders } from "@/helpers/user.helper";
import type { IUser } from "@/types/user";
import { assignFace, AssignResult } from "./assign";
import { ensureFaceReviewTables } from "./store";
import { syncSuggestions } from "./sync";

type Rows<T = any> = T[];
const rowsOf = (r: any): Rows => (r as any).rows ?? r;
const uuidList = (ids: string[]) => sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);

async function logAction(user: IUser, fields: {
  action: string; faceId: string; assetId?: string | null; fromPersonId?: string | null;
  toPersonId?: string | null; distance?: number | null; ok: boolean; error?: string | null;
}): Promise<number | null> {
  const ins = (await appDb.all(sql`INSERT INTO face_review_log
    (ts, userId, userName, action, faceId, assetId, fromPersonId, toPersonId, distance, ok, error)
    VALUES (${new Date().toISOString()}, ${user.id}, ${user.name ?? null}, ${fields.action}, ${fields.faceId},
            ${fields.assetId ?? null}, ${fields.fromPersonId ?? null}, ${fields.toPersonId ?? null},
            ${fields.distance ?? null}, ${fields.ok ? 1 : 0}, ${fields.error ?? null})
    RETURNING id`)) as any[];
  return ins[0]?.id ?? null;
}

/** Live face ids of one unnamed group owned by the user. */
async function groupFaceIds(userId: string, clusterId: string): Promise<{ id: string; assetId: string }[]> {
  const r = await db.execute(sql`
    SELECT f.id::text AS id, f."assetId"::text AS "assetId"
    FROM asset_face f
    JOIN asset a ON a.id = f."assetId"
    JOIN person p ON p."personGroupId" = f."personGroupId" AND p."ownerId" = ${userId}::uuid
    WHERE f."personGroupId" = ${clusterId}::uuid AND f."deletedAt" IS NULL AND f."isVisible" = true
      AND p.name = '' AND p."ownerId" = ${userId}::uuid
      AND a."ownerId" = ${userId}::uuid AND a."deletedAt" IS NULL AND a.visibility <> 'locked'`);
  return rowsOf(r);
}

async function skippedFaceIds(userId: string, clusterId: string): Promise<Set<string>> {
  const rows = (await appDb.all(sql`SELECT faceId FROM face_suggestion WHERE ownerId = ${userId}
    AND currentPersonId = ${clusterId} AND status IN ('rejected', 'excluded', 'hidden')`)) as any[];
  return new Set(rows.map((x) => x.faceId));
}

export async function assignFaces(user: IUser, faceIds: string[], target?: string) {
  await ensureFaceReviewTables();
  const results: AssignResult[] = [];
  for (const faceId of faceIds.slice(0, 500)) results.push(await assignFace(user, faceId, target));
  return results;
}

export async function assignGroup(user: IUser, clusterId: string, target?: string) {
  await ensureFaceReviewTables();
  let personId = target;
  if (!personId) {
    const majority = ((await appDb.all(sql`
      SELECT suggestedPersonId AS pid FROM face_suggestion
      WHERE ownerId = ${user.id} AND status = 'open' AND currentPersonId = ${clusterId} AND suggestedPersonId <> ''
      GROUP BY suggestedPersonId ORDER BY count(*) DESC, min(distance) ASC LIMIT 1`)) as any[])[0];
    personId = majority?.pid;
  }
  if (!personId) return { results: [] as AssignResult[], skipped: 0, error: "No suggestion for this group; choose a person." };
  const faces = await groupFaceIds(user.id, clusterId);
  const skip = await skippedFaceIds(user.id, clusterId);
  const results: AssignResult[] = [];
  let skipped = 0;
  for (const f of faces) {
    if (skip.has(f.id)) { skipped++; continue; }
    results.push(await assignFace(user, f.id, personId));
  }
  await syncSuggestions(user.id, true);
  return { results, skipped, personId };
}

export async function createPersonAndAssign(user: IUser, name: string, target: { faceIds?: string[]; clusterId?: string }) {
  await ensureFaceReviewTables();
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "Name required", results: [] as AssignResult[] };
  let faces: { id: string }[] = [];
  if (target.clusterId) {
    const all = await groupFaceIds(user.id, target.clusterId);
    const skip = await skippedFaceIds(user.id, target.clusterId);
    faces = all.filter((f) => !skip.has(f.id));
  } else {
    faces = (target.faceIds || []).slice(0, 500).map((id) => ({ id }));
  }
  if (!faces.length) return { ok: false, error: "No faces selected", results: [] as AssignResult[] };

  let person: any;
  try {
    const r = await fetch(`${ENV.IMMICH_URL}/api/people`, {
      method: "POST", headers: getUserHeaders(user), body: JSON.stringify({ name: trimmed }),
    });
    if (!r.ok) return { ok: false, error: `create person: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`, results: [] as AssignResult[] };
    person = await r.json();
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e), results: [] as AssignResult[] };
  }

  const results: AssignResult[] = [];
  for (const f of faces) results.push(await assignFace(user, f.id, person.id));
  if (target.clusterId) await syncSuggestions(user.id, true);
  const firstFail = results.find((r) => !r.ok);
  return { ok: results.some((r) => r.ok), error: firstFail?.error, personId: person.id, personName: trimmed, results };
}

export async function hideGroup(user: IUser, clusterId: string) {
  await ensureFaceReviewTables();
  const group = await groupFaceIds(user.id, clusterId);
  if (!group.length) return { ok: false, error: "Group not found" };
  let ok = false, error: string | null = null;
  try {
    const r = await fetch(`${ENV.IMMICH_URL}/api/people/${clusterId}`, {
      method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ isHidden: true }),
    });
    ok = r.ok;
    if (!ok) error = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e: any) { error = String(e?.message || e); }
  if (ok) {
    await appDb.run(sql`UPDATE face_suggestion SET status = 'hidden'
      WHERE ownerId = ${user.id} AND currentPersonId = ${clusterId} AND status IN ('open', 'excluded')`);
  }
  const logId = await logAction(user, { action: "hide-group", faceId: clusterId, fromPersonId: clusterId, ok, error });
  return { ok, error: error ?? undefined, logId };
}

export async function nameGroup(user: IUser, clusterId: string, name: string) {
  await ensureFaceReviewTables();
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "Name required" };
  const group = await groupFaceIds(user.id, clusterId);
  if (!group.length) return { ok: false, error: "Group not found" };
  let ok = false, error: string | null = null;
  try {
    const r = await fetch(`${ENV.IMMICH_URL}/api/people/${clusterId}`, {
      method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ name: trimmed }),
    });
    ok = r.ok;
    if (!ok) error = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e: any) { error = String(e?.message || e); }
  const logId = await logAction(user, { action: "name-group", faceId: clusterId, toPersonId: clusterId, ok, error });
  if (ok) await syncSuggestions(user.id, true);
  return { ok, error: error ?? undefined, logId, name: trimmed };
}

export async function excludeFaces(user: IUser, faceIds: string[], include: boolean) {
  await ensureFaceReviewTables();
  const now = new Date().toISOString();
  for (const faceId of faceIds.slice(0, 500)) {
    const s = ((await appDb.all(sql`SELECT assetId, status FROM face_suggestion
      WHERE faceId = ${faceId} AND ownerId = ${user.id}`)) as any[])[0];
    if (include) {
      if (s?.status !== "excluded") continue;
      await appDb.run(sql`UPDATE face_suggestion SET status = 'open' WHERE faceId = ${faceId} AND ownerId = ${user.id}`);
    } else if (s) {
      if (s.status !== "open") continue;
      await appDb.run(sql`UPDATE face_suggestion SET status = 'excluded' WHERE faceId = ${faceId} AND ownerId = ${user.id}`);
    } else {
      const r = await db.execute(sql`
        SELECT f."assetId", f."personGroupId" FROM asset_face f
        JOIN asset a ON a.id = f."assetId"
        WHERE f.id = ${faceId}::uuid AND a."ownerId" = ${user.id}::uuid`);
      const f = rowsOf(r)[0];
      if (!f) continue;
      await appDb.run(sql`INSERT OR IGNORE INTO face_suggestion
        (faceId, assetId, ownerId, suggestedPersonId, distance, currentPersonId, status, scannedAt)
        VALUES (${faceId}, ${f.assetId}, ${user.id}, '', 99, ${f.personGroupId ?? null}, 'excluded', ${now})`);
    }
    await logAction(user, { action: include ? "include" : "exclude", faceId, assetId: s?.assetId ?? null, ok: true });
  }
  return { ok: true };
}

/** "Stranger" for single faces: tool-only reject (does not touch Immich). Undoable. */
export async function rejectFaces(user: IUser, faceIds: string[]) {
  await ensureFaceReviewTables();
  const logIds: number[] = [];
  for (const faceId of faceIds.slice(0, 500)) {
    const s = ((await appDb.all(sql`SELECT assetId, suggestedPersonId, distance FROM face_suggestion
      WHERE faceId = ${faceId} AND ownerId = ${user.id}`)) as any[])[0];
    if (!s) {
      const r = await db.execute(sql`
        SELECT f."assetId", f."personGroupId" FROM asset_face f
        JOIN asset a ON a.id = f."assetId"
        WHERE f.id = ${faceId}::uuid AND a."ownerId" = ${user.id}::uuid`);
      const f = rowsOf(r)[0];
      if (!f) continue;
      const now = new Date().toISOString();
      await appDb.run(sql`INSERT OR IGNORE INTO face_suggestion
        (faceId, assetId, ownerId, suggestedPersonId, distance, currentPersonId, status, scannedAt)
        VALUES (${faceId}, ${f.assetId}, ${user.id}, '', 99, ${f.personGroupId ?? null}, 'rejected', ${now})`);
      const logId = await logAction(user, { action: "reject", faceId, assetId: f.assetId, ok: true });
      if (logId) logIds.push(logId);
      continue;
    }
    await appDb.run(sql`UPDATE face_suggestion SET status = 'rejected' WHERE faceId = ${faceId} AND ownerId = ${user.id}`);
    const logId = await logAction(user, {
      action: "reject", faceId, assetId: s.assetId, toPersonId: s.suggestedPersonId, distance: s.distance, ok: true,
    });
    if (logId) logIds.push(logId);
  }
  return { ok: true, logIds };
}

/** "Not a face": soft-delete face detections in Immich (DELETE /faces/{id}, force=false). Not undoable. */
export async function deleteFaces(user: IUser, faceIds: string[], clusterId?: string) {
  await ensureFaceReviewTables();
  const results: { faceId: string; ok: boolean; error?: string }[] = [];
  for (const faceId of faceIds.slice(0, 500)) {
    const s = ((await appDb.all(sql`SELECT assetId, currentPersonId, distance FROM face_suggestion
      WHERE faceId = ${faceId} AND ownerId = ${user.id}`)) as any[])[0];
    const live = rowsOf(await db.execute(sql`
      SELECT f."assetId", f."personGroupId" FROM asset_face f
      JOIN asset a ON a.id = f."assetId"
      WHERE f.id = ${faceId}::uuid AND f."deletedAt" IS NULL AND a."ownerId" = ${user.id}::uuid`))[0];
    if (!live) { results.push({ faceId, ok: false, error: "face not found" }); continue; }
    let ok = false, error: string | undefined;
    try {
      const r = await fetch(`${ENV.IMMICH_URL}/api/faces/${faceId}`, {
        method: "DELETE", headers: getUserHeaders(user), body: JSON.stringify({ force: false }),
      });
      ok = r.ok;
      if (!ok) error = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
    } catch (e: any) { error = String(e?.message || e); }
    await logAction(user, {
      action: "delete", faceId, assetId: live.assetId ?? s?.assetId, fromPersonId: clusterId ?? live.personGroupId ?? null,
      distance: s?.distance ?? null, ok, error,
    });
    if (ok && s) await appDb.run(sql`UPDATE face_suggestion SET status = 'deleted' WHERE faceId = ${faceId} AND ownerId = ${user.id}`);
    results.push({ faceId, ok, error });
  }
  return { results };
}

export async function deleteGroup(user: IUser, clusterId: string) {
  await ensureFaceReviewTables();
  const faces = await groupFaceIds(user.id, clusterId);
  const skip = await skippedFaceIds(user.id, clusterId);
  const toDelete = faces.filter((f) => !skip.has(f.id));
  const { results } = await deleteFaces(user, toDelete.map((f) => f.id), clusterId);
  return {
    deleted: results.filter((r) => r.ok).length,
    skipped: faces.length - toDelete.length,
    errors: results.filter((r) => !r.ok).length,
    error: results.find((r) => !r.ok)?.error,
  };
}

interface UndoResult { logId: number; ok: boolean; error?: string }

async function undoOne(user: IUser, logId: number): Promise<UndoResult> {
  const row = ((await appDb.all(sql`SELECT * FROM face_review_log WHERE id = ${logId} AND userId = ${user.id}`)) as any[])[0];
  if (!row || !row.ok || row.undoneAt || !["assign", "hide-group", "name-group", "reject"].includes(row.action)) {
    return { logId, ok: false, error: "cannot be undone" };
  }
  const now = new Date().toISOString();

  if (row.action === "reject") {
    await appDb.run(sql`UPDATE face_suggestion SET status = 'open' WHERE faceId = ${row.faceId} AND ownerId = ${user.id} AND status = 'rejected'`);
    await appDb.run(sql`UPDATE face_review_log SET undoneAt = ${now} WHERE id = ${row.id}`);
    await logAction(user, { action: "undo", faceId: row.faceId, assetId: row.assetId, ok: true });
    return { logId, ok: true };
  }

  if (row.action === "name-group") {
    const r = await fetch(`${ENV.IMMICH_URL}/api/people/${row.faceId}`, {
      method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ name: "" }),
    });
    const ok = r.ok;
    const error = ok ? undefined : `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
    await logAction(user, { action: "undo", faceId: row.faceId, fromPersonId: row.faceId, ok, error });
    if (ok) {
      await appDb.run(sql`UPDATE face_review_log SET undoneAt = ${now} WHERE id = ${row.id}`);
      await appDb.run(sql`UPDATE face_suggestion SET status = 'open' WHERE ownerId = ${user.id} AND currentPersonId = ${row.faceId} AND status = 'resolved'`);
    }
    return { logId, ok, error };
  }

  if (row.action === "hide-group") {
    const r = await fetch(`${ENV.IMMICH_URL}/api/people/${row.faceId}`, {
      method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ isHidden: false }),
    });
    const ok = r.ok;
    const error = ok ? undefined : `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
    await logAction(user, { action: "undo", faceId: row.faceId, fromPersonId: row.faceId, ok, error });
    if (ok) {
      await appDb.run(sql`UPDATE face_review_log SET undoneAt = ${now} WHERE id = ${row.id}`);
      await appDb.run(sql`UPDATE face_suggestion SET status = 'open' WHERE ownerId = ${user.id} AND currentPersonId = ${row.faceId} AND status = 'hidden'`);
    }
    return { logId, ok, error };
  }

  // assign: move the face back to its previous person. If it had none, move it to a fresh unnamed
  // person instead (the API cannot un-assign; Immich's clustering may merge it again later).
  let target: string = row.fromPersonId;
  if (!target) {
    const c = await fetch(`${ENV.IMMICH_URL}/api/people`, {
      method: "POST", headers: getUserHeaders(user), body: JSON.stringify({}),
    });
    if (!c.ok) return { logId, ok: false, error: `create person: HTTP ${c.status} ${(await c.text()).slice(0, 200)}` };
    target = (await c.json()).id;
  }
  const r = await fetch(`${ENV.IMMICH_URL}/api/faces/${target}`, {
    method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ id: row.faceId }),
  });
  const ok = r.ok;
  const error = ok ? undefined : `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
  await logAction(user, {
    action: "undo", faceId: row.faceId, assetId: row.assetId, fromPersonId: row.toPersonId, toPersonId: target,
    distance: row.distance, ok, error,
  });
  if (ok) {
    await appDb.run(sql`UPDATE face_review_log SET undoneAt = ${now} WHERE id = ${row.id}`);
    await appDb.run(sql`UPDATE face_suggestion SET status = 'open', currentPersonId = ${target} WHERE faceId = ${row.faceId} AND ownerId = ${user.id}`);
  }
  return { logId, ok, error };
}

export async function undoLogs(user: IUser, logIds: number[]) {
  await ensureFaceReviewTables();
  const results: UndoResult[] = [];
  for (const id of logIds.map(Number).filter(Boolean).slice(0, 500)) results.push(await undoOne(user, id));
  if (results.some((r) => r.ok)) await syncSuggestions(user.id, true);
  const bad = results.filter((r) => !r.ok);
  return { results, ok: !bad.length, error: bad[0]?.error };
}
