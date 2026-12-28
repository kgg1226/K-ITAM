-- 공용 배정(03-flows 6 "공용 배정", 03-decisions 13-321 · 리뷰 R-273) — 자산 사용자 칸의 값 "공용" 과 사용 조직.
-- 정기 점검 분기 "업무환경 보안 점검"(03-flows 26 "업무환경 보안 점검 줄"). 건수는 periodic_check.counts 에 남는다.

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'WORKPLACE_REVIEW';

-- AlterTable
ALTER TABLE "asset" ADD COLUMN "shared_org_id" UUID;

-- 사람과 공용이 함께 찰 수 없다
ALTER TABLE "asset" ADD CONSTRAINT "asset_holder_or_shared" CHECK ("holder_id" IS NULL OR "shared_org_id" IS NULL);

-- CreateIndex
CREATE INDEX "asset_shared_org_id_idx" ON "asset"("shared_org_id");

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_shared_org_id_fkey" FOREIGN KEY ("shared_org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
