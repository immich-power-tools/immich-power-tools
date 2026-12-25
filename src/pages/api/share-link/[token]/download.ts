import { ENV } from "@/config/environment";
import { appDb } from "@/db";
import { apiKeys } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { JsonWebTokenError } from "jsonwebtoken";
import { NextApiResponse } from "next";

import { NextApiRequest } from "next";
import { areAssetsInShare, verifyShareToken } from "@/handlers/serverUtils/shareLink.utils";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { token } = req.query;
  const assetIds: unknown = req.body?.assetIds;
  try {
    if (!token) {
      return res.status(404).json({ message: "Token not found" });
    }
    if (req.method !== "POST") {
      return res.status(405).json({ message: "Method not allowed" });
    }

    const decoded = verifyShareToken(token);

    if (!Array.isArray(assetIds) || assetIds.length === 0) {
      return res.status(400).json({ message: "assetIds must be a non-empty array" });
    }
    // The share key can read everything the sharer owns: only allow assets
    // this link actually exposes.
    if (!(await areAssetsInShare(decoded, assetIds))) {
      return res.status(403).json({ message: "Some assets are not part of this share link" });
    }

    const [keyRow] = await appDb
      .select({ secret: apiKeys.secret })
      .from(apiKeys)
      .where(and(eq(apiKeys.userId, decoded.userId), eq(apiKeys.purpose, "share")))
      .limit(1);

    if (!keyRow) {
      return res.status(403).json({ message: "Share key not configured. Please set up sharing in Power Tools." });
    }

    const targetUrl = `${ENV.IMMICH_URL}/api/download/archive`;

    const response = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify({ assetIds }),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': keyRow.secret,
      },
    })

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }

    // Get the image data from the response
    const imageBuffer = await response.arrayBuffer()

    // Set the appropriate headers for the image response
    res.setHeader('Content-Type', response.headers.get('Content-Type') || 'image/png')
    res.setHeader('Content-Length', imageBuffer.byteLength)

    // Send the image data
    res.send(Buffer.from(imageBuffer))

  } catch (error) {
    if (error instanceof JsonWebTokenError) {
      return res.status(401).json({ message: "Please check your link and try again. Looks like it's expired." });
    }
    return res.status(500).json({ message: (error as Error).message });
  }
}