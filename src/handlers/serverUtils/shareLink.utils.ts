import { db } from "@/config/db";
import { ENV } from "@/config/environment";
import { assetFaces, assets, exif } from "@/schema";
import { albums } from "@/schema/albums.schema";
import { albumsAssetsAssets } from "@/schema/albumAssetsAssets.schema";
import { ShareLinkFilters } from "@/types/shareLink";
import { and, eq, gte, inArray, lte, SQL } from "drizzle-orm";
import type { PgSelect } from "drizzle-orm/pg-core";
import { JsonWebTokenError, verify } from "jsonwebtoken";

export interface DecodedShareLink extends ShareLinkFilters {
  userId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value);

/** Verifies a share link token; throws JsonWebTokenError if it is invalid. */
export const verifyShareToken = (token: unknown): DecodedShareLink => {
  if (typeof token !== "string") throw new JsonWebTokenError("Token missing");
  const decoded = verify(token, ENV.JWT_SECRET);
  if (typeof decoded !== "object" || !isUuid((decoded as DecodedShareLink).userId)) {
    throw new JsonWebTokenError("Token has no owner");
  }
  return decoded as DecodedShareLink;
};

/**
 * Conditions that define which assets a share link exposes: always limited to
 * the sharer's own assets, then narrowed by the filters baked into the token.
 * `personIds` overrides the token's people (callers must keep it a subset).
 */
export const shareAssetConditions = (
  share: DecodedShareLink,
  personIds: string[] = share.personIds ?? []
): (SQL | undefined)[] => {
  const albumIds = share.albumIds ?? [];
  return [
    eq(assets.ownerId, share.userId),
    personIds.length > 0 ? inArray(assetFaces.personGroupId, personIds) : undefined,
    albumIds.length > 0 ? inArray(albums.id, albumIds) : undefined,
    share.startDate ? gte(assets.createdAt, new Date(share.startDate)) : undefined,
    share.endDate ? lte(assets.createdAt, new Date(share.endDate)) : undefined,
    eq(assets.status, "active"),
    eq(assets.visibility, "timeline"),
    eq(assets.isOffline, false),
  ];
};

/**
 * Adds the joins shareAssetConditions relies on to a dynamic query over
 * assets: `withShareJoins(db.select(fields).from(assets).$dynamic())`.
 */
export const withShareJoins = <T extends PgSelect>(query: T) =>
  query
    .innerJoin(assetFaces, eq(assets.id, assetFaces.assetId))
    .leftJoin(albumsAssetsAssets, eq(assets.id, albumsAssetsAssets.assetId))
    .leftJoin(albums, eq(albumsAssetsAssets.albumId, albums.id))
    .innerJoin(exif, eq(exif.assetId, assets.id));

/** True when every one of assetIds is exposed by the share link. */
export const areAssetsInShare = async (share: DecodedShareLink, assetIds: string[]) => {
  const unique = Array.from(new Set(assetIds));
  if (unique.length === 0 || !unique.every(isUuid)) return false;
  const rows = await withShareJoins(db.select({ id: assets.id }).from(assets).$dynamic())
    .where(and(...shareAssetConditions(share), inArray(assets.id, unique)))
    .groupBy(assets.id);
  return rows.length === unique.length;
};

/** True when the person appears on at least one asset the share link exposes. */
export const isPersonInShare = async (share: DecodedShareLink, personId: string) => {
  if (!isUuid(personId)) return false;
  const rows = await withShareJoins(db.select({ id: assets.id }).from(assets).$dynamic())
    .where(and(...shareAssetConditions(share), eq(assetFaces.personGroupId, personId)))
    .limit(1);
  return rows.length > 0;
};
