-- 정기 점검 반기 "직무 분리 보완 검토"(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318 · 리뷰 R-270).
-- 건수는 periodic_check.counts 에, 검토한 사람(person.id)은 새 칸 reviewer_id 에 남는다. 외래 키는 두지 않는다(checked_by 와 같다).

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'SEGREGATION_REVIEW';

-- AlterTable
ALTER TABLE "periodic_check" ADD COLUMN "reviewer_id" UUID;
