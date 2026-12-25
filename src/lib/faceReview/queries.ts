import { sql } from "drizzle-orm";
import { db } from "@/config/db";
import { appDb } from "@/db";
import { ensureFaceReviewTables } from "./store";
import { syncSuggestions } from "./sync";

const rowsOf = (r: any): any[] => (r as any).rows ?? r;
const uuidList = (ids: string[]) => sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);

export interface ReviewFaceSuggestion {
  suggestedPersonId: string | null;
  suggestedName: string | null;
  secondPersonId: string | null;
  secondName: string | null;
  secondDistance: number | null;
  distance: number | null;
  excluded?: boolean;
  status?: string | null;
}

export interface ReviewFace extends ReviewFaceSuggestion {
  faceId: string;
  assetId: string;
  currentPersonId: string | null;
  capturedAt: string | null;
  w: number | null;
  h: number | null;
  x1: number | null;
  y1: number | null;
  x2: number | null;
  y2: number | null;
}

export interface ReviewGroupBreakdown { personId: string; name: string; n: number }

export interface ReviewGroup {
  clusterId: string;
  size: number;
  majority: number;
  withSuggestion: number;
  excluded: number;
  noSuggestion: number;
  majorityPersonId: string | null;
  majorityName: string | null;
  majorityShare: number;
  bestDistance: number | null;
  breakdown: ReviewGroupBreakdown[];
  rep: {
    faceId: string; assetId: string; distance: number | null;
  } | null;
  previewFaces: { faceId: string; assetId: string }[];
}

async function namesFor(ownerId: string, ids: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return {};
  const r = await db.execute(sql`
    SELECT "personGroupId"::text AS id, name FROM person
    WHERE "ownerId" = ${ownerId}::uuid AND "personGroupId" IN (${uuidList(unique)})`);
  const out: Record<string, string> = {};
  rowsOf(r).forEach((p) => { out[p.id] = p.name ?? ""; });
  return out;
}

export interface ReviewPeopleSummary { personId: string; name: string; groups: number; faces: number }

export async function getReviewGroups(ownerId: string, opts: {
  sort?: string; dir?: string; limit: number; offset: number; query?: string; filter?: string;
}) {
  await ensureFaceReviewTables();
  await syncSuggestions(ownerId, false);

  const unnamed = rowsOf(await db.execute(sql`
    SELECT f."personGroupId"::text AS "clusterId", count(*)::int AS size
    FROM asset_face f
    JOIN asset a ON a.id = f."assetId"
    LEFT JOIN person p ON p."personGroupId" = f."personGroupId" AND p."ownerId" = ${ownerId}::uuid
    WHERE a."ownerId" = ${ownerId}::uuid AND a."deletedAt" IS NULL AND a.visibility <> 'locked'
      AND f."deletedAt" IS NULL AND f."isVisible" = true AND f."personGroupId" IS NOT NULL
      AND COALESCE(p.name, '') = '' AND COALESCE(p."isHidden", false) = false
    GROUP BY f."personGroupId"`));

  const openSug = (await appDb.all(sql`
    SELECT currentPersonId AS cid, suggestedPersonId AS pid, count(*) AS n, min(distance) AS md
    FROM face_suggestion
    WHERE ownerId = ${ownerId} AND status = 'open' AND currentPersonId IS NOT NULL AND suggestedPersonId <> ''
    GROUP BY currentPersonId, suggestedPersonId`)) as any[];
  const excludedRows = (await appDb.all(sql`
    SELECT currentPersonId AS cid, count(*) AS n FROM face_suggestion
    WHERE ownerId = ${ownerId} AND currentPersonId IS NOT NULL AND status IN ('excluded', 'rejected')
    GROUP BY currentPersonId`)) as any[];
  const excludedBy = new Map(excludedRows.map((r) => [r.cid as string, Number(r.n)]));

  const byGroup = new Map<string, { pid: string; n: number; md: number }[]>();
  for (const r of openSug) {
    const list = byGroup.get(r.cid) ?? [];
    list.push({ pid: r.pid, n: Number(r.n), md: Number(r.md) });
    byGroup.set(r.cid, list);
  }
  for (const list of byGroup.values()) list.sort((a, b) => b.n - a.n || a.md - b.md);

  const allNames = await namesFor(ownerId, openSug.map((r) => r.pid));

  interface GroupBase {
    clusterId: string; size: number; excluded: number;
    raw: { pid: string; n: number; md: number }[];
    noSuggestion: number;
    withSuggestion: number;
    majority: number;
    majorityPersonId: string | null;
    majorityName: string | null;
    bestDistance: number | null;
  }
  const allGroups: GroupBase[] = unnamed.map((row: any) => {
    const raw = byGroup.get(row.clusterId) ?? [];
    const withSuggestion = raw.reduce((sum, x) => sum + x.n, 0);
    const excluded = excludedBy.get(row.clusterId) ?? 0;
    const top = raw[0];
    return {
      clusterId: row.clusterId,
      size: Number(row.size),
      excluded,
      raw,
      noSuggestion: Math.max(0, Number(row.size) - withSuggestion - excluded),
      withSuggestion,
      majority: top?.n ?? 0,
      majorityPersonId: top?.pid ?? null,
      majorityName: top ? (allNames[top.pid] || null) : null,
      bestDistance: top?.md ?? null,
    };
  });

  const q = String(opts.query || "").trim().toLowerCase();
  const filter = String(opts.filter || "all");
  const filtered = allGroups.filter((g) => {
    if (q && !(g.majorityName || "").toLowerCase().includes(q)) return false;
    if (filter === "suggested" && !g.raw.length) return false;
    if (filter === "no-suggestion" && g.raw.length > 0) return false;
    if (filter === "excluded" && g.excluded === 0) return false;
    if (filter === "high" && !(g.bestDistance != null && g.bestDistance <= 0.35)) return false;
    return true;
  });

  const sortKey = ["size", "suggestion", "best"].includes(String(opts.sort)) ? String(opts.sort) : "size";
  const sign = opts.dir === "asc" ? 1 : -1;
  const value = (g: GroupBase) =>
    sortKey === "suggestion" ? g.majority : sortKey === "best" ? (g.bestDistance ?? 99) : g.size;
  filtered.sort((a, b) => {
    if (sortKey === "best") return (value(a) - value(b)) * (sign === 1 ? 1 : -1) || b.size - a.size;
    return sign * (value(a) - value(b)) || b.size - a.size;
  });

  const total = filtered.length;
  const page = filtered.slice(opts.offset, opts.offset + opts.limit);
  const cids = page.map((g) => g.clusterId);

  // Suggested-face representative (closest open suggestion) per group on this page.
  const repBy = new Map<string, { faceId: string; assetId: string; distance: number | null }>();
  if (cids.length) {
    const repRows = (await appDb.all(sql`
      SELECT * FROM (
        SELECT currentPersonId AS cid, faceId, assetId, distance,
               row_number() OVER (PARTITION BY currentPersonId ORDER BY distance) AS rk
        FROM face_suggestion
        WHERE ownerId = ${ownerId} AND status = 'open' AND currentPersonId IN (${sql.join(cids.map((c) => sql`${c}`), sql`, `)})
      ) WHERE rk = 1`)) as any[];
    repRows.forEach((r) => repBy.set(r.cid, { faceId: r.faceId, assetId: r.assetId, distance: r.distance ?? null }));
    // Fallback: any live face of the group (for groups with no suggestions).
    const needFallback = cids.filter((c) => !repBy.has(c));
    if (needFallback.length) {
      const r = await db.execute(sql`
        SELECT DISTINCT ON (f."personGroupId") f."personGroupId"::text AS cid, f.id::text AS "faceId", f."assetId"::text AS "assetId"
        FROM asset_face f
        JOIN asset a ON a.id = f."assetId"
        WHERE f."personGroupId" IN (${sql.join(needFallback.map((c) => sql`${c}::uuid`), sql`, `)})
          AND a."ownerId" = ${ownerId}::uuid AND a."deletedAt" IS NULL AND a.visibility <> 'locked'
          AND f."deletedAt" IS NULL AND f."isVisible" = true
        ORDER BY f."personGroupId", f.id`);
      rowsOf(r).forEach((x) => repBy.set(x.cid, { faceId: x.faceId, assetId: x.assetId, distance: null }));
    }
  }

  const previewBy = new Map<string, { faceId: string; assetId: string }[]>();
  if (cids.length) {
    const pr = rowsOf(await db.execute(sql`
      SELECT cid, "faceId", "assetId" FROM (
        SELECT f."personGroupId"::text AS cid, f.id::text AS "faceId", f."assetId"::text AS "assetId",
               row_number() OVER (PARTITION BY f."personGroupId" ORDER BY f.id) AS rn
        FROM asset_face f
        JOIN asset a ON a.id = f."assetId"
        WHERE f."personGroupId" IN (${sql.join(cids.map((c) => sql`${c}::uuid`), sql`, `)})
          AND a."ownerId" = ${ownerId}::uuid AND a."deletedAt" IS NULL AND a.visibility <> 'locked'
          AND f."deletedAt" IS NULL AND f."isVisible" = true
      ) x WHERE rn <= 6`));
    for (const row of pr) {
      const list = previewBy.get(row.cid) ?? [];
      list.push({ faceId: row.faceId, assetId: row.assetId });
      previewBy.set(row.cid, list);
    }
  }

  const groups: ReviewGroup[] = page.map((g) => {
    const top = g.raw[0];
    return {
      clusterId: g.clusterId,
      size: g.size,
      majority: g.majority,
      withSuggestion: g.withSuggestion,
      excluded: g.excluded,
      noSuggestion: g.noSuggestion,
      majorityPersonId: g.majorityPersonId,
      majorityName: g.majorityName,
      majorityShare: top && g.withSuggestion > 0 ? top.n / g.withSuggestion : 0,
      bestDistance: g.bestDistance,
      breakdown: g.raw.map((x) => ({ personId: x.pid, name: allNames[x.pid] || "?", n: x.n })),
      rep: repBy.get(g.clusterId) ?? null,
      previewFaces: previewBy.get(g.clusterId) ?? [],
    };
  });

  const byPerson = new Map<string, { groups: Set<string>; faces: number }>();
  for (const r of openSug) {
    const entry = byPerson.get(r.pid) ?? { groups: new Set<string>(), faces: 0 };
    entry.groups.add(r.cid);
    entry.faces += Number(r.n);
    byPerson.set(r.pid, entry);
  }
  const peopleSummary: ReviewPeopleSummary[] = Array.from(byPerson.entries())
    .map(([personId, v]) => ({
      personId,
      name: allNames[personId] || "Unknown",
      groups: v.groups.size,
      faces: v.faces,
    }))
    .sort((a, b) => b.faces - a.faces)
    .slice(0, 8);

  return { total, groups, names: allNames, peopleSummary };
}

export async function getLooseFaces(ownerId: string, opts: { limit: number; offset: number }) {
  await ensureFaceReviewTables();
  await syncSuggestions(ownerId, false);
  const total = Number((((await appDb.all(sql`
    SELECT count(*) AS n FROM face_suggestion
    WHERE ownerId = ${ownerId} AND status IN ('open', 'excluded') AND currentPersonId IS NULL AND suggestedPersonId <> ''`)) as any[])[0]?.n) ?? 0);
  const rows = (await appDb.all(sql`
    SELECT faceId, assetId, suggestedPersonId, distance, secondPersonId, secondDistance, currentPersonId,
           capturedAt, imageWidth AS w, imageHeight AS h, x1, y1, x2, y2, status
    FROM face_suggestion
    WHERE ownerId = ${ownerId} AND status IN ('open', 'excluded') AND currentPersonId IS NULL AND suggestedPersonId <> ''
    ORDER BY distance ASC LIMIT ${opts.limit} OFFSET ${opts.offset}`)) as any[];
  const names = await namesFor(ownerId, rows.flatMap((r) => [r.suggestedPersonId, r.secondPersonId]));
  const faces: ReviewFace[] = rows.map((r) => ({
    faceId: r.faceId, assetId: r.assetId, currentPersonId: r.currentPersonId ?? null,
    capturedAt: r.capturedAt ?? null, w: r.w ?? null, h: r.h ?? null,
    x1: r.x1 ?? null, y1: r.y1 ?? null, x2: r.x2 ?? null, y2: r.y2 ?? null,
    suggestedPersonId: r.suggestedPersonId || null,
    suggestedName: r.suggestedPersonId ? names[r.suggestedPersonId] || null : null,
    secondPersonId: r.secondPersonId ?? null,
    secondName: r.secondPersonId ? names[r.secondPersonId] || null : null,
    secondDistance: r.secondDistance ?? null,
    distance: r.distance ?? null,
    excluded: r.status === "excluded",
    status: r.status,
  }));
  return { total, faces, names };
}

export async function getGroupDetail(ownerId: string, clusterId: string) {
  await ensureFaceReviewTables();
  await syncSuggestions(ownerId, false);
  const p = rowsOf(await db.execute(sql`
    SELECT name, "isHidden" AS hidden FROM person
    WHERE "personGroupId" = ${clusterId}::uuid AND "ownerId" = ${ownerId}::uuid LIMIT 1`))[0];
  if (!p || p.hidden || (p.name && p.name.length > 0)) return null;

  const live = rowsOf(await db.execute(sql`
    SELECT f.id::text AS "faceId", f."assetId"::text AS "assetId", f."personGroupId"::text AS "currentPersonId",
           f."imageWidth" AS w, f."imageHeight" AS h,
           f."boundingBoxX1" AS x1, f."boundingBoxY1" AS y1, f."boundingBoxX2" AS x2, f."boundingBoxY2" AS y2,
           a."localDateTime" AS ldt
    FROM asset_face f
    JOIN asset a ON a.id = f."assetId"
    WHERE f."personGroupId" = ${clusterId}::uuid AND f."deletedAt" IS NULL AND f."isVisible" = true
      AND a."ownerId" = ${ownerId}::uuid AND a."deletedAt" IS NULL AND a.visibility <> 'locked'
    ORDER BY f.id LIMIT 500`));
  const ids = live.map((f) => f.faceId as string);
  let sugBy = new Map<string, any>();
  if (ids.length) {
    const sugRows = (await appDb.all(sql`
      SELECT faceId, suggestedPersonId, distance, secondPersonId, secondDistance, status, currentPersonId
      FROM face_suggestion WHERE ownerId = ${ownerId} AND faceId IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)) as any[];
    sugBy = new Map(sugRows.map((r) => [r.faceId, r]));
  }
  const names = await namesFor(ownerId, [...live.map((f) => sugBy.get(f.faceId)?.suggestedPersonId), ...live.map((f) => sugBy.get(f.faceId)?.secondPersonId)]);
  const faces: ReviewFace[] = live.map((f) => {
    const s = sugBy.get(f.faceId);
    return {
      faceId: f.faceId, assetId: f.assetId, currentPersonId: f.currentPersonId ?? null,
      capturedAt: f.ldt ? new Date(f.ldt).toISOString() : null,
      w: f.w ?? null, h: f.h ?? null,
      x1: f.x1 ?? null, y1: f.y1 ?? null, x2: f.x2 ?? null, y2: f.y2 ?? null,
      suggestedPersonId: s?.suggestedPersonId || null,
      suggestedName: s?.suggestedPersonId ? names[s.suggestedPersonId] || null : null,
      secondPersonId: s?.secondPersonId ?? null,
      secondName: s?.secondPersonId ? names[s.secondPersonId] || null : null,
      secondDistance: s?.secondDistance ?? null,
      distance: s?.distance ?? null,
      excluded: s?.status === "excluded",
      status: s?.status ?? null,
    };
  });
  return { cluster: { id: clusterId, name: p.name ?? "" }, total: faces.length, faces, names };
}

export async function getReviewLog(ownerId: string, limit: number) {
  await ensureFaceReviewTables();
  const rows = (await appDb.all(sql`SELECT * FROM face_review_log
    WHERE userId = ${ownerId} ORDER BY id DESC LIMIT ${limit}`)) as any[];
  const ids = rows.flatMap((r) => [r.fromPersonId, r.toPersonId]).filter(Boolean);
  const names = await namesFor(ownerId, ids);
  return rows.map((r) => ({
    ...r,
    fromName: r.fromPersonId ? names[r.fromPersonId] || "(unnamed)" : null,
    toName: r.toPersonId ? names[r.toPersonId] || "(unnamed)" : null,
    undoable: !!r.ok && !r.undoneAt && ["assign", "hide-group", "name-group", "reject"].includes(r.action),
  }));
}

export async function getNamedPeople(ownerId: string) {
  const r = await db.execute(sql`
    SELECT "personGroupId"::text AS id, name, "isHidden" AS hidden FROM person
    WHERE "ownerId" = ${ownerId}::uuid AND name <> ''
    ORDER BY lower(name)`);
  return rowsOf(r);
}
