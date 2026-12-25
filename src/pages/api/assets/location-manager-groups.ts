import { db } from "@/config/db";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { assets, exif } from "@/schema";
import { albums } from "@/schema/albums.schema";
import { albumsAssetsAssets } from "@/schema/albumAssetsAssets.schema";
import { and, count, countDistinct, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";

/**
 * Missing-location queue buckets for the unified Locations page.
 * GET ?groupBy=date|album&sortBy=date|asset_count|name&sortOrder=asc|desc
 * Mirrors location-manager-assets' "no GPS" scope so counts agree with the grid.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const currentUser = await getCurrentUser(req);
  if (!currentUser) return res.status(401).json({ error: "Unauthorized" });

  const groupBy = req.query.groupBy === "album" ? "album" : "date";
  const allowedSorts = groupBy === "date" ? ["date", "asset_count"] : ["name", "asset_count"];
  const sortBy = allowedSorts.includes(String(req.query.sortBy))
    ? String(req.query.sortBy)
    : groupBy === "date"
      ? "date"
      : "asset_count";
  const sortOrder = req.query.sortOrder === "asc" ? "asc" : "desc";

  const missingWhere = and(
    eq(assets.ownerId, currentUser.id),
    eq(assets.visibility, "timeline"),
    eq(assets.status, "active"),
    isNull(assets.deletedAt),
    isNotNull(assets.createdAt),
    isNull(exif.latitude)
  );
  const takenAt = sql`COALESCE(${exif.dateTimeOriginal}, ${assets.localDateTime})`;

  try {
    const [totalRow] = await db
      .select({ total: count() })
      .from(assets)
      .leftJoin(exif, eq(exif.assetId, assets.id))
      .where(missingWhere);

    let rows: { label: string; value: string; asset_count: number }[];
    if (groupBy === "album") {
      const raw = await db
        .select({
          label: albums.albumName,
          value: albums.id,
          asset_count: countDistinct(assets.id),
        })
        .from(assets)
        .leftJoin(exif, eq(exif.assetId, assets.id))
        .innerJoin(albumsAssetsAssets, eq(albumsAssetsAssets.assetId, assets.id))
        .innerJoin(albums, eq(albums.id, albumsAssetsAssets.albumId))
        .where(and(missingWhere, isNull(albums.deletedAt)))
        .groupBy(albums.id, albums.albumName);
      rows = raw.map((r) => ({ label: r.label ?? "Untitled album", value: r.value, asset_count: Number(r.asset_count) }));
    } else {
      const day = sql<string>`DATE(${takenAt})::text`;
      const raw = await db
        .select({ label: day, value: day, asset_count: count() })
        .from(assets)
        .leftJoin(exif, eq(exif.assetId, assets.id))
        .where(missingWhere)
        .groupBy(sql`DATE(${takenAt})`);
      rows = raw.map((r) => ({ label: r.label, value: r.value, asset_count: Number(r.asset_count) }));
    }

    rows.sort((a, b) => {
      const diff =
        sortBy === "asset_count"
          ? a.asset_count - b.asset_count
          : sortBy === "name"
            ? a.label.localeCompare(b.label)
            : a.value.localeCompare(b.value);
      return sortOrder === "asc" ? diff : -diff;
    });

    return res.status(200).json({
      groupBy,
      sortBy,
      sortOrder,
      total: Number(totalRow?.total ?? 0),
      rows,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message });
  }
}
