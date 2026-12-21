// Re-attach a face to a person (undo a detach).
import { ENV } from "@/config/environment";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getUserHeaders } from "@/helpers/user.helper";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).end();
  try {
    const { faceId, personGroupId } = req.body || {};
    if (!faceId || !personGroupId)
      return res.status(400).json({ error: "faceId and personGroupId required" });
    const user = await getCurrentUser(req);
    const rr = await fetch(`${ENV.IMMICH_URL}/api/faces/${personGroupId}`, {
      method: "PUT",
      headers: getUserHeaders(user as any),
      body: JSON.stringify({ id: faceId }),
    });
    if (!rr.ok) throw new Error(`reassign failed (${rr.status})`);
    return res.status(200).json({ ok: true });
  } catch (error: any) {
    return res.status(500).json({ ok: false, error: error?.message });
  }
}
