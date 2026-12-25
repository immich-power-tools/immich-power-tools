// pages/api/proxy.js

import { ENV } from '@/config/environment';
import { appDb } from '@/db';
import { apiKeys } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { verify } from 'jsonwebtoken';
import { NextApiRequest, NextApiResponse } from 'next'
import { streamFromUpstream } from '@/lib/proxyStream';
import { areAssetsInShare, isPersonInShare, isUuid, verifyShareToken, DecodedShareLink } from '@/handlers/serverUtils/shareLink.utils';

const SIZES = ["thumbnail", "preview", "original", "video"];

export const config = {
  api: {
    bodyParser: false,
    responseLimit: false,
  },
}


export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ message: 'Method Not Allowed' })
  }

  const { id, size, token, p } = req.query;
  if (!token) {
    return res.status(401).json({ message: 'Unauthorized' })
  }

  if (!isUuid(id) || (size !== undefined && !SIZES.includes(size as string))) {
    return res.status(400).json({ message: 'Invalid request' })
  }

  let share: DecodedShareLink;
  try {
    const previewDecoded = verify(token as string, ENV.JWT_SECRET) as { token: string };
    share = verifyShareToken(previewDecoded.token);
  } catch (error) {
    return res.status(401).json({ message: 'Token is invalid' })
  }
  const userId = share.userId;

  const isPeople = p === "true";
  const inShare = isPeople ? await isPersonInShare(share, id) : await areAssetsInShare(share, [id]);
  if (!inShare) {
    return res.status(404).json({ message: 'Not found' })
  }

  const [keyRow] = await appDb
    .select({ secret: apiKeys.secret })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.purpose, "share")))
    .limit(1);

  if (!keyRow) {
    return res.status(403).json({ message: 'Share key not configured. Please set up sharing in Power Tools.' });
  }

  const resource = isPeople ? "people" : "assets";
  const baseURL = `${ENV.IMMICH_URL}/api/${resource}/${id}`;
  const version = size === "original" ? "original" : "thumbnail";
  let targetUrl = `${baseURL}/${version}?size=${encodeURIComponent((size as string) ?? "")}`;

  // Originals (shared photos and videos) can be large: stream them with Range
  // support instead of buffering the whole file in memory.
  if (version === "original") {
    try {
      const failed = await streamFromUpstream(req, res, targetUrl, { 'x-api-key': keyRow.secret });
      if (failed) {
        console.error('Error fetching original:', failed.status);
        res.status(failed.status).json({ message: 'Failed to load asset' });
      }
    } catch (error) {
      console.error('Error:', error);
      res.status(500).json({ message: 'Internal Server Error' });
    }
    return;
  }

  try {
    // Forward the request to the target API
    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-api-key': keyRow.secret,
      },
    })

    if (!response.ok) {
      console.error('Error fetching thumbnail:', response.status)
      return res.status(response.status).json({ message: 'Failed to load thumbnail' })
    }

    // Get the image data from the response
    const imageBuffer = await response.arrayBuffer()

    // Set the appropriate headers for the image response
    res.setHeader('Content-Type', response.headers.get('Content-Type') || 'image/png')
    res.setHeader('Content-Length', imageBuffer.byteLength)

    // Send the image data
    res.send(Buffer.from(imageBuffer))
  } catch (error: any) {
    console.error('Error:', error)
    res.status(500).json({ message: 'Internal Server Error' })
  }
}