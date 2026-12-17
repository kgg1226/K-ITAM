-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'NETWORK_MAP_REVIEW';

-- CreateTable
CREATE TABLE "network_map_version" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "file_key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "note" VARCHAR(200) NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "network_map_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "network_map_version_version_key" ON "network_map_version"("version");
