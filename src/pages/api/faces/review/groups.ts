import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getReviewGroups } from "@/lib/faceReview/queries";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });
  const limit = Math.min(parseInt(String(req.query.limit || "60"), 10) || 60, 200);
  const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);
  const sort = String(req.query.sort || "size");
  const dir = String(req.query.dir || "desc");
  const query = String(req.query.query || "");
  const filter = String(req.query.filter || "all");
  return res.status(200).json(await getReviewGroups(user.id, { sort, dir, limit, offset, query, filter }));
}
