-- 외부 공개 서버 판정 · 후보 · 분기 점검(03-flows 42 · 26, 03-decisions 13-319 · 리뷰 R-271).
-- cloud_exposure: 매일 cloud-exposure 작업이 EC2 · 보안그룹 · 로드 밸런서 · RDS 설정으로 바꿔 쓰는 자원별 판정.
-- public_candidate: 도메인 확인이 찾은 공인 IP 를 관리 IP 와 맞춘 클라우드 밖 후보.
-- cloud_sync_run.kind 에 EXPOSURE, 정기 점검 업무에 PUBLIC_SERVER_REVIEW 를 더한다.

CREATE TABLE "cloud_exposure" (
    "provider" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "address" VARCHAR(255),
    "open_ports" TEXT[],
    "exposed" BOOLEAN NOT NULL,
    "wide" BOOLEAN NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_exposure_pkey" PRIMARY KEY ("provider","resource_id"),
    CONSTRAINT "cloud_exposure_kind" CHECK ("kind" IN ('EC2', 'LB', 'RDS'))
);

CREATE TABLE "public_candidate" (
    "asset_id" UUID NOT NULL,
    "ip" VARCHAR(45) NOT NULL,
    "state" TEXT NOT NULL,
    "found_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),
    "decided_by" TEXT,

    CONSTRAINT "public_candidate_pkey" PRIMARY KEY ("asset_id","ip"),
    CONSTRAINT "public_candidate_state" CHECK ("state" IN ('PENDING', 'CONFIRMED', 'DISMISSED'))
);

CREATE INDEX "public_candidate_state_idx" ON "public_candidate"("state");

ALTER TABLE "public_candidate" ADD CONSTRAINT "public_candidate_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cloud_sync_run" DROP CONSTRAINT "cloud_sync_run_kind";
ALTER TABLE "cloud_sync_run" ADD CONSTRAINT "cloud_sync_run_kind" CHECK ("kind" IN ('RESOURCES', 'BILL', 'BACKUP', 'EXPOSURE'));

ALTER TYPE "PeriodicCheckTask" ADD VALUE 'PUBLIC_SERVER_REVIEW';
