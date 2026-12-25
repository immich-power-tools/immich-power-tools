import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import {
  assignFaces, assignGroup, createPersonAndAssign, deleteFaces, deleteGroup,
  excludeFaces, hideGroup, nameGroup, rejectFaces, undoLogs,
} from "@/lib/faceReview/actions";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ message: "Method Not Allowed" });
  const user = await getCurrentUser(req);
  if (!user) return res.status(403).json({ message: "Unauthorized" });

  const body = req.body || {};
  const action = String(body.action || "");
  const faceIds: string[] = Array.isArray(body.faceIds) ? body.faceIds.map(String) : [];
  const clusterId = body.clusterId ? String(body.clusterId) : "";
  const personId = body.personId ? String(body.personId) : undefined;

  switch (action) {
    case "assign":
      if (!faceIds.length) return res.status(400).json({ message: "faceIds required" });
      return res.status(200).json({ results: await assignFaces(user, faceIds, personId) });
    case "assign_group":
      if (!clusterId) return res.status(400).json({ message: "clusterId required" });
      return res.status(200).json(await assignGroup(user, clusterId, personId));
    case "new_person":
      if (!body.name) return res.status(400).json({ message: "name required" });
      if (!clusterId && !faceIds.length) return res.status(400).json({ message: "clusterId or faceIds required" });
      return res.status(200).json(await createPersonAndAssign(user, String(body.name), clusterId ? { clusterId } : { faceIds }));
    case "hide_group":
      if (!clusterId) return res.status(400).json({ message: "clusterId required" });
      return res.status(200).json(await hideGroup(user, clusterId));
    case "name_group":
      if (!clusterId || !body.name) return res.status(400).json({ message: "clusterId and name required" });
      return res.status(200).json(await nameGroup(user, clusterId, String(body.name)));
    case "exclude":
      if (!faceIds.length) return res.status(400).json({ message: "faceIds required" });
      return res.status(200).json(await excludeFaces(user, faceIds, !!body.include));
    case "reject":
      if (!faceIds.length) return res.status(400).json({ message: "faceIds required" });
      return res.status(200).json(await rejectFaces(user, faceIds));
    case "delete_faces":
      if (!faceIds.length) return res.status(400).json({ message: "faceIds required" });
      return res.status(200).json(await deleteFaces(user, faceIds));
    case "delete_group":
      if (!clusterId) return res.status(400).json({ message: "clusterId required" });
      return res.status(200).json(await deleteGroup(user, clusterId));
    case "undo":
      if (!Array.isArray(body.logIds) || !body.logIds.length) return res.status(400).json({ message: "logIds required" });
      return res.status(200).json(await undoLogs(user, body.logIds));
    default:
      return res.status(400).json({ message: `Unknown action: ${action}` });
  }
}
