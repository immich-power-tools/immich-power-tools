// Detach a face: create a new empty person and move the face to it.
import { ENV } from "@/config/environment";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { getUserHeaders } from "@/helpers/user.helper";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).end();
  try {
    const { faceId } = req.body || {};
    if (!faceId) return res.status(400).json({ error: "faceId required" });
    const user = await getCurrentUser(req);
    const headers = getUserHeaders(user as any);

    const pr = await fetch(`${ENV.IMMICH_URL}/api/people`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    if (!pr.ok) throw new Error(`create person failed (${pr.status})`);
    const newPerson = await pr.json();

    // PUT /faces/{personId} with body { id: faceId } reassigns the face to that person
    const rr = await fetch(`${ENV.IMMICH_URL}/api/faces/${newPerson.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ id: faceId }),
    });
    if (!rr.ok) throw new Error(`reassign failed (${rr.status})`);

    return res.status(200).json({ ok: true, newPersonId: newPerson.id });
  } catch (error: any) {
    return res.status(500).json({ ok: false, error: error?.message });
  }
}
