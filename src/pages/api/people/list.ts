// Next.js API route support: https://nextjs.org/docs/api-routes/introduction
import { db } from "@/config/db";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { assetFaces, assets, person } from "@/schema";
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  ilike,
  isNull,
  lte,
  ne,
} from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";

type ISortField = "assetCount" | "updatedAt" | "createdAt";

interface IQuery {
  page: number;
  perPage: number;
  type: string;
  maximumAssetCount: number;
  sort: ISortField;
  sortOrder: "asc" | "desc";
  query: string;
  visibility: "all" | "visible" | "hidden";
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  try {
    const {
      page = 1,
      perPage = 60,
      maximumAssetCount: maxValue = 1000000,
      sort = "assetCount",
      sortOrder = "desc",
      type = "all",
      query = "",
      visibility = "all",
    } = req.query as any as IQuery;

    const currentUser = await getCurrentUser(req);
    const maximumAssetCount = !maxValue || maxValue <= 0 ? 1000000 : maxValue;
    // query params arrive as strings; coerce to numbers so limit/offset apply
    // (drizzle silently returns every row from the offset otherwise).
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const perPageNum = Math.max(1, parseInt(String(perPage), 10) || 60);

    // Immich v4: people are shared within a cluster group; faces link to a
    // person by personGroupId, and a person can span assets owned by several
    // users. Count faces by personGroupId (matching Immich's own statistics)
    // whoever owns the asset, external libraries included. Deleted assets
    // (trash, offline or excluded files) don't count, and people left with no
    // other photos are not listed, like in the Immich app.
    const assetCount = countDistinct(assets.id);

    const whereClause = and(
      eq(person.ownerId, currentUser.id),
      type === "all"
        ? undefined
        : type === "nameless"
          ? eq(person.name, "")
          : ne(person.name, ""),
      query && query.length > 0 ? ilike(person.name, `%${query}%`) : undefined,
      visibility === "visible"
        ? eq(person.isHidden, false)
        : visibility === "hidden"
          ? eq(person.isHidden, true)
          : undefined
    );

    const baseQuery = db
      .select({
        id: person.personGroupId,
        name: person.name,
        birthDate: person.birthDate,
        isHidden: person.isHidden,
        updatedAt: person.updatedAt,
        assetCount,
      })
      .from(person)
      .leftJoin(
        assetFaces,
        and(
          eq(assetFaces.personGroupId, person.personGroupId),
          isNull(assetFaces.deletedAt),
          eq(assetFaces.isVisible, true)
        )
      )
      .leftJoin(
        assets,
        and(eq(assets.id, assetFaces.assetId), isNull(assets.deletedAt))
      )
      .where(whereClause)
      .having(and(gt(assetCount, 0), lte(assetCount, maximumAssetCount)))
      .groupBy(person.ownerId, person.personGroupId);

    const orderBy =
      sort === "updatedAt"
        ? sortOrder === "asc"
          ? asc(person.updatedAt)
          : desc(person.updatedAt)
        : sortOrder === "asc"
          ? asc(assetCount)
          : desc(assetCount);

    const people = await baseQuery
      .orderBy(orderBy)
      .limit(perPageNum)
      .offset((pageNum - 1) * perPageNum);

    // Total count (for pagination): same filters, without limit/offset.
    const matching = db
      .select({ id: person.personGroupId })
      .from(person)
      .leftJoin(
        assetFaces,
        and(
          eq(assetFaces.personGroupId, person.personGroupId),
          isNull(assetFaces.deletedAt),
          eq(assetFaces.isVisible, true)
        )
      )
      .leftJoin(
        assets,
        and(eq(assets.id, assetFaces.assetId), isNull(assets.deletedAt))
      )
      .where(whereClause)
      .having(and(gt(assetCount, 0), lte(assetCount, maximumAssetCount)))
      .groupBy(person.ownerId, person.personGroupId)
      .as("matching");
    const [{ total }] = await db.select({ total: count() }).from(matching);

    return res.status(200).json({
      people,
      total,
    });
  } catch (error: any) {
    res.status(500).json({
      error: error?.message,
    });
  }
}
