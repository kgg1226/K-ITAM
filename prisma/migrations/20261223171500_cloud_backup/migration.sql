-- 핵심 자산 복구 계획의 마지막 백업 줄(03-flows 40 · 03-decisions 13-302 보완 · 리뷰 R-291).
-- cloud_backup: 매일 cloud-backup 작업이 AWS Backup ListProtectedResources 로 바꿔 쓰는 자원별 마지막 백업 시각.
-- cloud_sync_run.kind 에 BACKUP(백업 시각 수집 실행)을 더한다.

CREATE TABLE "cloud_backup" (
    "provider" TEXT NOT NULL,
    "resource_arn" TEXT NOT NULL,
    "last_backup_at" TIMESTAMP(3) NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_backup_pkey" PRIMARY KEY ("provider","resource_arn")
);

ALTER TABLE "cloud_sync_run" DROP CONSTRAINT "cloud_sync_run_kind";
ALTER TABLE "cloud_sync_run" ADD CONSTRAINT "cloud_sync_run_kind" CHECK ("kind" IN ('RESOURCES', 'BILL', 'BACKUP'));
