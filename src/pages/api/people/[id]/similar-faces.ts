import { db } from "@/config/db";
import { getCurrentUser } from "@/handlers/serverUtils/user.utils";
import { assetFaces, assets, person } from "@/schema";
import { faceSearch } from "@/schema/faceSearch.schema";
import { and, avg, cosineDistance, count, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";

type ISortField = "assetCount" | "updatedAt" | "createdAt";

interface IQuery {
  id: string;
  page: number;
  perPage: number;
  name: "nameless" | "tagged" | "all";
  minimumAssetCount: number;
  sort: ISortField;
  sortOrder: "asc" | "desc";
  threshold?: string;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  try {
    const { id, threshold = "0.5", name } = req.query as any as IQuery;
    const currentUser = await getCurrentUser(req);

    const [personRecord] = await db
      .select()
      .from(person)
      .where(and(eq(person.personGroupId, id), eq(person.ownerId, currentUser.id)))
      .limit(1);

    if (!personRecord) {
      return res.status(404).json({ error: "Person not found" });
    }

    // Sample up to 10 faces of the template person.
    const templateFaces = db
      .select({
        face_id: assetFaces.id,
        embedding: faceSearch.embedding,
        dummy: sql<number>`1`.as("dummy"),
      })
      .from(faceSearch)
      .innerJoin(assetFaces, eq(assetFaces.id, faceSearch.faceId))
      .where(
        and(
          eq(assetFaces.personGroupId, id),
          eq(assetFaces.ownerId, currentUser.id),
          isNull(assetFaces.deletedAt),
          eq(assetFaces.isVisible, true)
        )
      )
      .orderBy(sql`RANDOM()`)
      .limit(10)
      .as("template_faces");

    // All candidate faces belonging to the current user's other people.
    const targetFaces = db
      .select({
        face_id: assetFaces.id,
        person_id: assetFaces.personGroupId,
        asset_id: assetFaces.assetId,
        embedding: faceSearch.embedding,
        dummy: sql<number>`1`.as("dummy"),
      })
      .from(faceSearch)
      .innerJoin(assetFaces, eq(assetFaces.id, faceSearch.faceId))
      .innerJoin(assets, and(eq(assets.id, assetFaces.assetId), isNull(assets.deletedAt)))
      .innerJoin(
        person,
        and(
          eq(person.personGroupId, assetFaces.personGroupId),
          eq(person.ownerId, currentUser.id)
        )
      )
      .where(
        and(
          ne(assetFaces.personGroupId, id),
          eq(assetFaces.ownerId, currentUser.id),
          isNull(assetFaces.deletedAt),
          eq(assetFaces.isVisible, true),
          eq(assets.ownerId, currentUser.id)
        )
      )
      .as("target_faces");

    const similarity = sql<number>`1 - (${cosineDistance(
      sql`target_faces.embedding`,
      sql`template_faces.embedding`
    )})`.as("similarity");

    // Every target face compared against every template face.
    const pairs = db
      .select({
        face_id: sql<string>`target_faces.face_id`.as("face_id"),
        person_id: sql<string>`target_faces.person_id`.as("person_id"),
        asset_id: sql<string>`target_faces.asset_id`.as("asset_id"),
        similarity,
      })
      .from(targetFaces)
      .innerJoin(templateFaces, eq(templateFaces.dummy, targetFaces.dummy))
      .as("pairs");

    // Average similarity per target person, ignoring weak pairs.
    const avgScores = db
      .select({
        person_id_with_avg_score: sql<string>`pairs.person_id`.as("person_id_with_avg_score"),
        avg_score: avg(sql`pairs.similarity`),
      })
      .from(pairs)
      .where(gt(sql`pairs.similarity`, 0.15))
      .groupBy(sql`pairs.person_id`)
      .having(gt(count(), 3))
      .orderBy(sql`avg(pairs.similarity) desc`)
      .limit(12)
      .as("avg_scores");

    const allBest = db
      .selectDistinctOn([sql`pairs.person_id`], {
        id: person.personGroupId,
        name: person.name,
        birthDate: person.birthDate,
        isHidden: person.isHidden,
        updatedAt: person.updatedAt,
        assetId: sql<string>`pairs.asset_id`.as("assetId"),
        faceSearch: sql<string>`pairs.face_id`.as("faceSearch"),
        similarity: sql<number>`pairs.similarity`.as("similarity"),
      })
      .from(pairs)
      .innerJoin(
        avgScores,
        eq(sql`avg_scores.person_id_with_avg_score`, sql`pairs.person_id`)
      )
      .innerJoin(
        person,
        and(
          eq(person.personGroupId, sql`pairs.person_id`),
          eq(person.ownerId, currentUser.id)
        )
      )
      .where(
        and(
          ne(person.personGroupId, id),
          gt(sql`pairs.similarity`, 0.15)
        )
      )
      .orderBy(sql`pairs.person_id`, sql`pairs.similarity desc`)
      .as("all_best");

    const thresholdNum = Number(threshold) || 0.5;
    const people = await db
      .select()
      .from(allBest)
      .orderBy(sql`similarity desc`)
      .limit(12);

    const filteredPeople = people.filter((record: any) => {
      if ((record.similarity ?? 0) < thresholdNum) return false;
      if (name === "nameless") return !record.name || record.name === "";
      if (name === "tagged") return !!record.name;
      return true;
    });

    return res.status(200).json(filteredPeople);
  } catch (error: any) {
    return res.status(500).json({ error: error?.message });
  }
}
