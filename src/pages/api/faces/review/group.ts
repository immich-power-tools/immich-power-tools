import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getGroupDetail } from "@/lib/faceReview/queries";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });
  const clusterId = String(req.query.clusterId || "");
  if (!clusterId) return res.status(400).json({ message: "clusterId required" });
  const detail = await getGroupDetail(user.id, clusterId);
  if (!detail) return res.status(404).json({ message: "Unnamed group not found" });
  return res.status(200).json(detail);
}
