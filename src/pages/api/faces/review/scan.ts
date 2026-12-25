import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getProgress, startScan } from "@/lib/faceReview/scan";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });
  if (req.method === "POST") {
    await startScan(user.id, !!req.body?.reset);
  } else if (req.method !== "GET") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }
  return res.status(200).json(await getProgress(user.id));
}
