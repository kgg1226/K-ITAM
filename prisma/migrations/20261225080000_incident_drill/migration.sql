-- 사고 대응 모의훈련 · 연 1회 사고 대응 모의훈련 줄(03-flows 8 "모의훈련" · 26 "사고 대응 모의훈련 줄", 03-decisions 13-343 · 리뷰 R-289).
-- 훈련 신고는 자산 칸 · 자산 이력을 건드리지 않고 이 표에만 남는다. 자산은 비워도 되고, 자산을 지우면 비운다(SET NULL).
-- CreateEnum
CREATE TYPE "IncidentDrillResult" AS ENUM ('CONFIRMED', 'DISMISSED');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'INCIDENT_DRILL_REVIEW';

-- CreateTable
CREATE TABLE "incident_drill" (
    "id" UUID NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "asset_id" UUID,
    "report_note" TEXT NOT NULL,
    "reported_by" TEXT NOT NULL,
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" "IncidentDrillResult",
    "judge_note" TEXT,
    "judged_by" TEXT,
    "judged_at" TIMESTAMP(3),
    "checks_done" INTEGER,
    "checks_total" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "incident_drill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "incident_drill_reported_at_idx" ON "incident_drill"("reported_at");

-- AddForeignKey
ALTER TABLE "incident_drill" ADD CONSTRAINT "incident_drill_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
