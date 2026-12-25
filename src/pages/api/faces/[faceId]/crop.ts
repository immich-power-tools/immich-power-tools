// Crop a face from the asset preview (sharp), for the Review Faces page.
import { db } from "@/config/db";
import { ENV } from "@/config/environment";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getUserHeaders } from "@/helpers/user.helper";
import { assetFaces } from "@/schema";
import { eq } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";
import sharp from "sharp";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const { faceId } = req.query as any;
    const user = await getCurrentUser(req);
    const rows = await db
      .select()
      .from(assetFaces)
      .where(eq(assetFaces.id, faceId))
      .limit(1);
    const f = rows?.[0];
    if (!f) return res.status(404).end();

    const r = await fetch(
      `${ENV.IMMICH_URL}/api/assets/${f.assetId}/thumbnail?size=preview`,
      { headers: getUserHeaders(user as any) }
    );
    if (!r.ok) return res.status(404).end();
    const buf = Buffer.from(await r.arrayBuffer());

    const meta = await sharp(buf).metadata();
    const W = meta.width || f.imageWidth || 1;
    const H = meta.height || f.imageHeight || 1;
    const sx = W / (f.imageWidth || W);
    const sy = H / (f.imageHeight || H);
    const bx1 = f.boundingBoxX1 * sx;
    const by1 = f.boundingBoxY1 * sy;
    const bx2 = f.boundingBoxX2 * sx;
    const by2 = f.boundingBoxY2 * sy;
    const pad = 0.35 * Math.max(bx2 - bx1, by2 - by1);
    const left = Math.max(0, Math.round(bx1 - pad));
    const top = Math.max(0, Math.round(by1 - pad));
    const width = Math.max(1, Math.min(W - left, Math.round(bx2 - bx1 + 2 * pad)));
    const height = Math.max(1, Math.min(H - top, Math.round(by2 - by1 + 2 * pad)));

    const out = await sharp(buf)
      .extract({ left, top, width, height })
      .resize(160, 160)
      .jpeg({ quality: 80 })
      .toBuffer();

    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "max-age=86400");
    return res.status(200).send(out);
  } catch (error: any) {
    return res.status(500).json({ error: error?.message });
  }
}
