-- 클라우드 네트워크 구성도(03-flows 43, 03-decisions 13-350 · 리뷰 R-294).
-- cloud_map: 매일 cloud-map 작업이 공급자마다 한 줄로 바꿔 쓰는 그림 재료. cloud_sync_run.kind 에 MAP 을 더한다.

CREATE TABLE "cloud_map" (
    "provider" TEXT NOT NULL,
    "collected_at" TIMESTAMP(3) NOT NULL,
    "map" JSONB NOT NULL,
    "unplaced" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "cloud_map_pkey" PRIMARY KEY ("provider")
);

ALTER TABLE "cloud_sync_run" DROP CONSTRAINT "cloud_sync_run_kind";
ALTER TABLE "cloud_sync_run" ADD CONSTRAINT "cloud_sync_run_kind" CHECK ("kind" IN ('RESOURCES', 'BILL', 'BACKUP', 'EXPOSURE', 'MAP'));
