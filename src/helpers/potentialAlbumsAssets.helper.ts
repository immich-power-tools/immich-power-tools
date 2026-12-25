// Asset-detail fetchers for the Potential Albums right-panel grid: either
// a single day, or a date range (trip). Both share one endpoint
// (potential-albums-assets.ts) via a `groupBy` param — this file holds the
// two DB-querying implementations.
import { db } from "@/config/db";
import { isFlipped } from "@/helpers/asset.helper";
import { albumsAssetsAssets, assets, exif } from "@/schema";
import { and, asc, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";

const cleanRows = (rows: any[]) =>
  rows.map((row: any) => ({
    ...row,
    exifImageWidth: isFlipped(row.orientation || 0) ? row.exifImageHeight : row.exifImageWidth,
    exifImageHeight: isFlipped(row.orientation || 0) ? row.exifImageWidth : row.exifImageHeight,
  }));

const ASSET_COLUMNS = {
  id: assets.id,
  ownerId: assets.ownerId,
  type: assets.type,
  originalPath: assets.originalPath,
  isFavorite: assets.isFavorite,
  duration: assets.duration,
  originalFileName: assets.originalFileName,
  // thumbhash is bytea, which the drizzle schema doesn't model.
  thumbhash: sql<Buffer | null>`${assets}."thumbhash"`,
  deletedAt: assets.deletedAt,
  exifImageWidth: exif.exifImageWidth,
  exifImageHeight: exif.exifImageHeight,
  dateTimeOriginal: exif.dateTimeOriginal,
  orientation: exif.orientation,
};

const exifDate = sql`${exif.dateTimeOriginal}::date`;

// Timeline assets of `ownerId` that are in no album (needs the album_asset
// and asset_exif left joins).
const orphanWhere = (ownerId: string, ...filters: (SQL | undefined)[]) =>
  and(
    isNull(albumsAssetsAssets.albumId),
    eq(assets.ownerId, ownerId),
    eq(assets.visibility, "timeline"),
    ...filters
  );

export const fetchDayAssets = async (ownerId: string, date: string) => {
  const rows = await db
    .select(ASSET_COLUMNS)
    .from(assets)
    .leftJoin(albumsAssetsAssets, eq(albumsAssetsAssets.assetId, assets.id))
    .leftJoin(exif, eq(exif.assetId, assets.id))
    .where(orphanWhere(ownerId, sql`${exifDate} = ${date}::date`))
    .orderBy(desc(exif.dateTimeOriginal));
  return cleanRows(rows);
};

// Optional `city` narrows the result to assets whose EXIF city matches the
// trip's dominant city. Assets with NULL city are included alongside the
// match: they may be photos taken during the trip but without GPS metadata
// (screenshots, edited copies, older devices, etc.) and excluding them would
// lose real trip content. If `city` is not provided the date range alone
// determines membership.
export const fetchTripAssets = async (ownerId: string, startDate: string, endDate: string, city: string | null) => {
  const rows = await db
    .select({ ...ASSET_COLUMNS, city: exif.city, country: exif.country })
    .from(assets)
    .leftJoin(albumsAssetsAssets, eq(albumsAssetsAssets.assetId, assets.id))
    .leftJoin(exif, eq(exif.assetId, assets.id))
    .where(
      orphanWhere(
        ownerId,
        sql`${exifDate} BETWEEN ${startDate}::date AND ${endDate}::date`,
        city ? or(eq(exif.city, city), isNull(exif.city)) : undefined
      )
    )
    .orderBy(asc(exif.dateTimeOriginal));
  return cleanRows(rows);
};
