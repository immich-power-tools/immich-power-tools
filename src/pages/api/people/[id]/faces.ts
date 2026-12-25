// Faces of a given person (for the Review Faces page).
import { db } from "@/config/db";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { assetFaces, assets } from "@/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { id } = req.query as any;
    const offset = parseInt((req.query.offset as string) || "0", 10);
    const limit = Math.min(parseInt((req.query.limit as string) || "30", 10), 100);
    const user = await getCurrentUser(req);

    const faces = await db
      .select({
        faceId: assetFaces.id,
        assetId: assetFaces.assetId,
        x1: assetFaces.boundingBoxX1,
        y1: assetFaces.boundingBoxY1,
        x2: assetFaces.boundingBoxX2,
        y2: assetFaces.boundingBoxY2,
        iw: assetFaces.imageWidth,
        ih: assetFaces.imageHeight,
      })
      .from(assetFaces)
      // Skip faces on deleted assets (trash, offline or excluded files)
      .innerJoin(
        assets,
        and(eq(assets.id, assetFaces.assetId), isNull(assets.deletedAt))
      )
      .where(
        and(
          eq(assetFaces.personGroupId, id),
          eq(assetFaces.ownerId, user.id),
          isNull(assetFaces.deletedAt),
          eq(assetFaces.isVisible, true)
        )
      )
      .orderBy(asc(assetFaces.assetId))
      .limit(limit)
      .offset(offset);

    return res.status(200).json({ faces });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message });
  }
}
