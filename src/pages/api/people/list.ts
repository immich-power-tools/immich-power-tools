// Next.js API route support: https://nextjs.org/docs/api-routes/introduction
import { db } from "@/config/db";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { assetFaces, person } from "@/schema";
import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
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
    // and keep face filters in the JOIN condition so that people are never
    // dropped. Previously the asset filters sat in the WHERE clause of a
    // leftJoin, turning it into an inner join and dropping every person whose
    // faces live only on external-library or other users' assets.
    const assetCount = countDistinct(assetFaces.assetId);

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
      .where(whereClause)
      .having(lte(assetCount, maximumAssetCount))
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

    // Total count (for pagination) via a separate grouped query.
    const totalRows = await db
      .select({ pg: person.personGroupId })
      .from(person)
      .where(
        and(
          eq(person.ownerId, currentUser.id),
          type === "all"
            ? undefined
            : type === "nameless"
              ? eq(person.name, "")
              : ne(person.name, ""),
          query && query.length > 0
            ? ilike(person.name, `%${query}%`)
            : undefined,
          visibility === "visible"
            ? eq(person.isHidden, false)
            : visibility === "hidden"
              ? eq(person.isHidden, true)
              : undefined
        )
      )
      .groupBy(person.personGroupId);

    return res.status(200).json({
      people,
      total: totalRows.length,
    });
  } catch (error: any) {
    res.status(500).json({
      error: error?.message,
    });
  }
}
