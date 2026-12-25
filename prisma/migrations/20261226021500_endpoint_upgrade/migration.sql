-- 지원 종료 OS 기기의 업그레이드 가능 여부(03-decisions 13-366 · 리뷰 R-302)
ALTER TABLE "endpoint_status" ADD COLUMN "upgrade_eligibility" TEXT,
ADD COLUMN "upgrade_failed" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "upgrade_at" TIMESTAMP(3);
