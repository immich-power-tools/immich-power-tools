import { sql } from "drizzle-orm";
import { db } from "@/config/db";
import { appDb } from "@/db";
import { ENV } from "@/config/environment";
import { getUserHeaders } from "@/helpers/user.helper";
import type { IUser } from "@/types/user";

export interface AssignResult { faceId: string; ok: boolean; error?: string; logId?: number }

/**
 * Assigns one face to a person via Immich (PUT /faces/{personGroupId}, body { id: faceId }),
 * writes the audit log and marks the suggestion as applied.
 */
export async function assignFace(user: IUser, faceId: string, target?: string): Promise<AssignResult> {
  const s = ((await appDb.all(sql`SELECT assetId, suggestedPersonId, distance FROM face_suggestion
    WHERE faceId = ${faceId} AND ownerId = ${user.id}`)) as any[])[0];
  const to: string | undefined = target || (s?.suggestedPersonId || undefined);
  if (!to) return { faceId, ok: false, error: "no suggestion" };

  // Re-read live state scoped to faces owned by the current user.
  const cur = await db.execute(sql`
    SELECT f."personGroupId", f."assetId"
    FROM asset_face f
    JOIN asset a ON a.id = f."assetId"
    WHERE f.id = ${faceId}::uuid AND f."deletedAt" IS NULL AND a."ownerId" = ${user.id}::uuid`);
  const curRow = ((cur as any).rows ?? cur)[0];
  if (!curRow) return { faceId, ok: false, error: "face no longer exists" };
  const fromPersonId: string | null = curRow.personGroupId ?? null;
  if (fromPersonId === to) return { faceId, ok: true };

  let ok = false, error: string | undefined;
  try {
    const r = await fetch(`${ENV.IMMICH_URL}/api/faces/${to}`, {
      method: "PUT", headers: getUserHeaders(user), body: JSON.stringify({ id: faceId }),
    });
    ok = r.ok;
    if (!ok) error = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e: any) { error = String(e?.message || e); }

  const ins = (await appDb.all(sql`INSERT INTO face_review_log
    (ts, userId, userName, action, faceId, assetId, fromPersonId, toPersonId, distance, ok, error)
    VALUES (${new Date().toISOString()}, ${user.id}, ${user.name ?? null}, 'assign', ${faceId}, ${curRow.assetId},
            ${fromPersonId}, ${to}, ${s?.distance ?? null}, ${ok ? 1 : 0}, ${error ?? null})
    RETURNING id`)) as any[];
  if (ok && s) await appDb.run(sql`UPDATE face_suggestion SET status = 'applied', currentPersonId = ${to} WHERE faceId = ${faceId}`);
  return { faceId, ok, error, logId: ins[0]?.id };
}
