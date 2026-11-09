-- 단계 8 — 월간 내보내기(export_snapshot)와 asset_event.seq(같은 시각 안의 순서, 02-data-model).
-- seq 는 이미 있는 행에 아무 순서로나 채워진다. 기존 행 중 같은 시각에 둘 이상 남은 것은
-- CSV 가져오기뿐이고 단계 8 전에는 운영 데이터가 없다.

-- CreateEnum
CREATE TYPE "ExportOrigin" AS ENUM ('SCHEDULE', 'CATCH_UP', 'MANUAL');

-- AlterTable
ALTER TABLE "asset_event" ADD COLUMN     "seq" BIGSERIAL NOT NULL;

-- CreateTable
CREATE TABLE "export_snapshot" (
    "id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "files" JSONB NOT NULL,
    "has_cost" BOOLEAN NOT NULL,
    "origin" "ExportOrigin" NOT NULL,
    "generated_by" TEXT,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "export_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "export_snapshot_period_key" ON "export_snapshot"("period");

-- CreateIndex
CREATE INDEX "export_snapshot_generated_at_idx" ON "export_snapshot"("generated_at");
