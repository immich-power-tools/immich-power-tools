import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getLooseFaces } from "@/lib/faceReview/queries";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });
  const limit = Math.min(parseInt(String(req.query.limit || "100"), 10) || 100, 300);
  const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);
  return res.status(200).json(await getLooseFaces(user.id, { limit, offset }));
}
