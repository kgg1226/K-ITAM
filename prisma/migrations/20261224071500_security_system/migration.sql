-- 보안시스템 표시 · 분기 정책 검토(03-decisions 13-314 · 리뷰 R-266)
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'SECURITY_SYSTEM_REVIEW';

ALTER TABLE "classification" ADD COLUMN "security_system" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "periodic_check" ADD COLUMN "items" JSONB;
