import type { NextApiRequest, NextApiResponse } from "next";
import { getFileRedirectUrl, decryptSecretStream, decryptSecretBox } from "./ente";
import _sodium from "libsodium-wrappers-sumo";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { parseRemoteOrigin, setProxiedMediaHeaders } from "./helpers";

const respondWithError = (res: NextApiResponse, status: number, message: string) => {
  return res.status(status).json({ error: message });
};

const ALLOWED_SIZES = new Set(["thumbnail", "preview"]);

const validateParams = (req: NextApiRequest) => {
  const { origin, assetId, key, thumbhash, size, platform } = req.query;

  if (!origin || Array.isArray(origin)) {
    return { error: "Query parameter 'origin' is required" };
  }
  if (!assetId || Array.isArray(assetId)) {
    return { error: "Query parameter 'assetId' is required" };
  }
  if (!key || Array.isArray(key)) {
    return { error: "Query parameter 'key' is required" };
  }

  let resolvedSize = "thumbnail";
  if (typeof size === "string") {
    resolvedSize = size;
  } else if (Array.isArray(size)) {
    return { error: "Query parameter 'size' must be a single value" };
  }

  if (!ALLOWED_SIZES.has(resolvedSize)) {
    return { error: "Query parameter 'size' must be either 'thumbnail' or 'preview'" };
  }

  const resolvedPlatform = typeof platform === "string" ? platform : "immich";

  const parsedOrigin = parseRemoteOrigin(origin);
  if (!parsedOrigin) {
    return { error: "Invalid origin provided" };
  }
  return {
    origin: parsedOrigin,
    assetId,
    key,
    size: resolvedSize,
    platform: resolvedPlatform,
    thumbhash: typeof thumbhash === "string" ? thumbhash : undefined,
  };
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return respondWithError(res, 405, "Method Not Allowed");
  }

  const currentUser = await getCurrentUser(req);
  if (!currentUser) {
    return respondWithError(res, 401, "Unauthorized");
  }

  const params = validateParams(req);
  if ("error" in params) {
    return respondWithError(res, 400, params.error as string);
  }

  try {
    // ── Ente: encrypted thumbnails ──
    if (params.platform === "ente") {
      const enteFileKey = typeof req.query.enteFileKey === "string" ? req.query.enteFileKey : "";
      const enteThumbnailHeader = typeof req.query.enteThumbnailHeader === "string" ? req.query.enteThumbnailHeader : "";
      const apiBase = typeof req.query.apiBase === "string" ? parseRemoteOrigin(req.query.apiBase) : params.origin;

      if (!enteFileKey || !enteThumbnailHeader) {
        return respondWithError(res, 400, "Missing Ente encryption params (enteFileKey, enteThumbnailHeader)");
      }
      if (!apiBase) {
        return respondWithError(res, 400, "Invalid apiBase provided");
      }

      await _sodium.ready;
      const fileKeyBytes = _sodium.from_base64(enteFileKey, _sodium.base64_variants.ORIGINAL);

      const redirectUrl = await getFileRedirectUrl(apiBase, params.key, params.assetId, "preview");
      const encryptedResp = await fetch(redirectUrl);
      if (!encryptedResp.ok) {
        return respondWithError(res, encryptedResp.status, "Failed to fetch Ente thumbnail");
      }
      const encrypted = Buffer.from(await encryptedResp.arrayBuffer());
      const decrypted = await decryptSecretStream(encrypted, enteThumbnailHeader, fileKeyBytes);

      setProxiedMediaHeaders(res, "image/jpeg", "image");
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.status(200).send(decrypted);
    }

    let targetUrl: string;

    if (params.platform === "nextcloud") {
      // Nextcloud public preview endpoint
      const dimensions = params.size === "preview" ? { x: 1080, y: 1080 } : { x: 250, y: 250 };
      const previewParams = new URLSearchParams({
        file: `/${params.assetId}`,
        x: String(dimensions.x),
        y: String(dimensions.y),
        mimeFallback: "true",
        a: "0",
      });
      targetUrl = `${params.origin}/apps/files_sharing/publicpreview/${encodeURIComponent(params.key)}?${previewParams.toString()}`;
    } else {
      // Immich thumbnail endpoint
      const search = new URLSearchParams({ key: params.key, size: params.size });
      if (params.thumbhash) {
        search.set("c", params.thumbhash);
      }
      targetUrl = `${params.origin}/api/assets/${encodeURIComponent(params.assetId)}/thumbnail?${search.toString()}`;
    }

    const response = await fetch(targetUrl, {
      headers: {
        accept: "image/*",
      },
    });

    if (!response.ok) {
      return respondWithError(res, response.status, "Failed to fetch thumbnail");
    }

    const arrayBuffer = await response.arrayBuffer();
    setProxiedMediaHeaders(res, response.headers.get("content-type") ?? "image/jpeg", "image");
    res.setHeader("Cache-Control", "private, max-age=60");
    return res.status(200).send(Buffer.from(arrayBuffer));
  } catch (error: any) {
    console.error("Thumbnail proxy error", error);
    return respondWithError(res, 500, "Thumbnail proxy failed");
  }
}
