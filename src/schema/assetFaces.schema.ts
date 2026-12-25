import { pgTable, uuid, integer, timestamp, boolean } from "drizzle-orm/pg-core";

export const assetFaces = pgTable("asset_face", {
    id: uuid("id").defaultRandom().primaryKey(),
    assetId: uuid("assetId").notNull(),
    personGroupId: uuid("personGroupId"),
    imageWidth: integer("imageWidth").notNull().default(0),
    imageHeight: integer("imageHeight").notNull().default(0),
    boundingBoxX1: integer("boundingBoxX1").notNull().default(0),
    boundingBoxY1: integer("boundingBoxY1").notNull().default(0),
    boundingBoxX2: integer("boundingBoxX2").notNull().default(0),
    boundingBoxY2: integer("boundingBoxY2").notNull().default(0),
    // Immich v4: soft-delete and face visibility
    deletedAt: timestamp("deletedAt", { withTimezone: true }),
    isVisible: boolean("isVisible").notNull().default(true),
    ownerId: uuid("ownerId"),
});
