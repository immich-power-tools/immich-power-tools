import { ENV } from '@/config/environment';
import { getCurrentUser } from '@/handlers/serverUtils/user.utils';
import { getUserHeaders } from '@/helpers/user.helper';
import { streamFromUpstream } from '@/lib/proxyStream';
import { NextApiRequest, NextApiResponse } from 'next'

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

  const { id } = req.query;
  const user = await getCurrentUser(req);
  if (!user) {
    return res.status(403).json({ message: 'Unauthorized' })
  }

  // Immich's playback endpoint serves the browser-playable (transcoded when
  // needed) video and supports Range requests; the original may be HEVC/MOV.
  const targetUrl = `${ENV.IMMICH_URL}/api/assets/${encodeURIComponent(String(id))}/video/playback`;

  try {
    const failed = await streamFromUpstream(req, res, targetUrl, getUserHeaders(user));
    if (failed) {
      console.error('Video proxy error:', failed.status, await failed.text().catch(() => ''));
      res.status(failed.status).json({ message: 'Failed to load video' });
    }
  } catch (error) {
    console.error('Video proxy error:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
}
