import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { NextApiRequest, NextApiResponse } from "next";

// Response headers a media player needs to stream and seek.
const FORWARDED_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
  "cache-control",
  "content-disposition",
];

/**
 * Fetch an upstream media URL and pipe it to the client without buffering it
 * in memory. Range/If-Range are forwarded, and the upstream status (200, 206,
 * 416) and range headers are passed back, so seeking works. The upstream
 * request is cancelled if the client disconnects.
 *
 * Returns the upstream Response when it failed (non-2xx other than 416) and
 * nothing has been sent yet, so the caller can report the error; otherwise
 * null. Throws only if the upstream request itself fails before streaming.
 */
export async function streamFromUpstream(
  req: NextApiRequest,
  res: NextApiResponse,
  url: string,
  headers: Record<string, string>
): Promise<Response | null> {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });

  const requestHeaders = { ...headers };
  if (typeof req.headers.range === "string") requestHeaders["Range"] = req.headers.range;
  if (typeof req.headers["if-range"] === "string") requestHeaders["If-Range"] = req.headers["if-range"];

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers: requestHeaders,
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) return null; // client already gone
    throw error;
  }

  if (!upstream.ok && upstream.status !== 416) return upstream;

  res.status(upstream.status);
  // fetch() decodes compressed bodies, so a compressed length would be wrong.
  const encoded = upstream.headers.has("content-encoding");
  for (const name of FORWARDED_HEADERS) {
    if (encoded && name === "content-length") continue;
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }

  if (req.method === "HEAD" || !upstream.body) {
    res.end();
    return null;
  }

  try {
    await pipeline(Readable.fromWeb(upstream.body as WebReadableStream), res);
  } catch (error: any) {
    // Clients closing mid-stream (seek, closing the player) is normal.
    if (!controller.signal.aborted && error?.code !== "ERR_STREAM_PREMATURE_CLOSE") {
      console.error("Stream from upstream failed:", error);
    }
    res.destroy();
  }
  return null;
}
