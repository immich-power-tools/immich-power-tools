import { db } from "@/config/db";
import { ENV } from "@/config/environment";
import { and, desc } from "drizzle-orm";
import { assets, exif } from "@/schema";
import { JsonWebTokenError, sign } from "jsonwebtoken";
import { NextApiResponse } from "next";

import { NextApiRequest } from "next";
import { cleanUpShareAsset, isFlipped } from "@/helpers/asset.helper";
import { withShareJoins, shareAssetConditions, verifyShareToken } from "@/handlers/serverUtils/shareLink.utils";
import { ShareLinkFilters } from "@/types/shareLink";

interface IQuery extends ShareLinkFilters {
  token: string
  ['personIds[]']?: string[]
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { token, ...rest } = req.query as any as IQuery

    const filters = {
      personIds: rest['personIds[]'] ?? rest.personIds ?? [],
    }

    if (!token) {
      return res.status(404).json({ message: "Token not found" });
    }

    const decoded = verifyShareToken(token);

    const newPreviewToken = sign({ token: token }, ENV.JWT_SECRET, {
      expiresIn: "2m"
    });

    const { personIds = [] } = decoded;
    let filteredPersonIds: string[] = personIds ?? [];
    const queryPersonIds = filters.personIds ? (Array.isArray(filters.personIds) ? filters.personIds : [filters.personIds]) : [];


    if (queryPersonIds.length > 0) {

      if (personIds.length === 0) {
        filteredPersonIds = queryPersonIds;
      } else {
        filteredPersonIds = queryPersonIds.filter((id) => personIds.includes(id));
      }
    }

    const dbAssets = await withShareJoins(db.select({
      id: assets.id,
      type: assets.type,
      originalPath: assets.originalPath,
      isFavorite: assets.isFavorite,
      duration: assets.duration,
      originalFileName: assets.originalFileName,
      deletedAt: assets.deletedAt,
      localDateTime: assets.localDateTime,
      exifImageWidth: exif.exifImageWidth,
      exifImageHeight: exif.exifImageHeight,
      ownerId: assets.ownerId,
      dateTimeOriginal: exif.dateTimeOriginal,
      url: assets.id,
      previewUrl: assets.id,
      videoURL: assets.id,
      orientation: exif.orientation,
    }).from(assets).$dynamic())
      .where(and(...shareAssetConditions(decoded, filteredPersonIds)))
      .orderBy(desc(assets.localDateTime));

    const cleanedAssets = dbAssets.map((asset) => {
      return {
        ...asset,
        localDateTime: new Date(asset.localDateTime),
        duration: asset.duration ?? 0,
        exifImageWidth: (isFlipped(asset.orientation) ? asset.exifImageHeight : asset.exifImageWidth) ?? 0,
        exifImageHeight: (isFlipped(asset.orientation) ? asset.exifImageWidth : asset.exifImageHeight) ?? 0,
        dateTimeOriginal: new Date(asset.dateTimeOriginal || new Date()).toISOString(),
      }
    }).map((asset) => cleanUpShareAsset(asset, newPreviewToken as string));

    return res.status(200).json({
      assets: cleanedAssets,
      filters: decoded as ShareLinkFilters
    });
  } catch (error) {
    if (error instanceof JsonWebTokenError) {
      return res.status(401).json({ message: "Please check your link and try again. Looks like it's expired." });
    }
    return res.status(500).json({ message: (error as Error).message });
  }
}