import { db } from "@/config/db";
import { ENV } from "@/config/environment";
import { shareAssetConditions, verifyShareToken } from "@/handlers/serverUtils/shareLink.utils";
import { count, desc, isNotNull, ne } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { assetFaces, assets, exif, person } from "@/schema";
import { and } from "drizzle-orm";
import { JsonWebTokenError, sign } from "jsonwebtoken";
import { NextApiResponse } from "next";

import { NextApiRequest } from "next";
import { albums } from "@/schema/albums.schema";
import { albumsAssetsAssets } from "@/schema/albumAssetsAssets.schema";
import { ASSET_SHARE_THUMBNAIL_PATH } from "@/config/routes";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { token } = req.query;
  try {
    if (!token) {
      return res.status(404).json({ message: "Token not found" });
    }

    const decoded = verifyShareToken(token);

    const newPreviewToken = sign({ token: token }, ENV.JWT_SECRET, {
      expiresIn: "2m"
    });

    const dbPeople = await db.select({
      id: person.personGroupId,
      name: person.name,
      thumbnailAssetId: person.faceAssetId,
      assetCount: count(assets.id),
    }).from(assets)
      .innerJoin(assetFaces, eq(assets.id, assetFaces.assetId))
      .innerJoin(albumsAssetsAssets, eq(assets.id, albumsAssetsAssets.assetId))
      .innerJoin(person, and(
        eq(assetFaces.personGroupId, person.personGroupId),
        eq(person.ownerId, assets.ownerId),
      ))
      .innerJoin(albums, eq(albumsAssetsAssets.albumId, albums.id))
      .innerJoin(exif, eq(exif.assetId, assets.id))
      .where(and(
        ...shareAssetConditions(decoded),
        isNotNull(person.personGroupId),
        ne(person.name, "")
      ))
      .groupBy(person.ownerId, person.personGroupId)
      .orderBy(desc(count(assets.id)));

    const cleanedPeople = dbPeople.map((person) => {
      return {
        ...person,
        thumbnailPath: person.thumbnailAssetId ? ASSET_SHARE_THUMBNAIL_PATH({ id: person.id, size: "thumbnail", token: newPreviewToken, isPeople: true }) : null
      }
    })

    return res.status(200).json(cleanedPeople);
  } catch (error) {
    if (error instanceof JsonWebTokenError) {
      return res.status(401).json({ message: "Please check your link and try again. Looks like it's expired." });
    }
    return res.status(500).json({ message: (error as Error).message });
  }
}