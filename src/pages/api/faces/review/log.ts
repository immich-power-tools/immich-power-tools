import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getReviewLog } from "@/lib/faceReview/queries";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });
  const limit = Math.min(parseInt(String(req.query.limit || "200"), 10) || 200, 500);
  return res.status(200).json(await getReviewLog(user.id, limit));
}
