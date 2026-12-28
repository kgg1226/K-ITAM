-- 클라우드 사용료 자동 반영 · AWS 밖 설치처 접근 키(03-flows 38, 03-decisions 13-342 · 13-344 · 리뷰 R-288).
-- cloud_bill    계정별 달 금액(최근 13개월, 매일 바꿔 씀) — 확정된 달만 계약의 달별 금액에 들어간다
-- cloud_account 청구액 수집에 나온 계정과 별칭 — 계약의 "연동 계정" 칸이 읽는다
-- cloud_credential 읽기 전용 접근 키의 암호문(AES-256-GCM, 키는 DATA_ENCRYPTION_KEY) — 평문을 두지 않는다
-- contract.cloud_account_id  계약에 반영할 계정(한 계정 한 계약 — 유일)
-- cost_accrual.auto_at · auto_off  자동으로 넣은 달 · 사람이 고쳐 다음 수집이 덮지 않는 달
-- cloud_sync_run.kind  자원 대조(RESOURCES) · 청구액 수집(BILL) — 기존 줄은 모두 자원 대조다

-- AlterTable
ALTER TABLE "cloud_sync_run" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'RESOURCES';

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "cloud_account_id" TEXT;

-- AlterTable
ALTER TABLE "cost_accrual" ADD COLUMN     "auto_at" TIMESTAMP(3),
ADD COLUMN     "auto_off" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "cloud_bill" (
    "provider" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "estimated" BOOLEAN NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_bill_pkey" PRIMARY KEY ("provider","account_id","period")
);

-- CreateTable
CREATE TABLE "cloud_account" (
    "provider" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "alias" TEXT,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_account_pkey" PRIMARY KEY ("provider","account_id")
);

-- CreateTable
CREATE TABLE "cloud_credential" (
    "provider" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "key_id_tail" TEXT NOT NULL,
    "saved_at" TIMESTAMP(3) NOT NULL,
    "saved_by" TEXT,
    "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "cloud_credential_pkey" PRIMARY KEY ("provider")
);

-- CreateIndex
CREATE INDEX "cloud_bill_period_idx" ON "cloud_bill"("period");

-- CreateIndex
CREATE INDEX "cloud_sync_run_kind_started_at_idx" ON "cloud_sync_run"("kind", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "contract_cloud_account_id_key" ON "contract"("cloud_account_id");


-- 계정 ID 는 12자리 숫자만
ALTER TABLE "cloud_bill" ADD CONSTRAINT "cloud_bill_account_id" CHECK ("account_id" ~ '^[0-9]{12}$');
ALTER TABLE "cloud_account" ADD CONSTRAINT "cloud_account_account_id" CHECK ("account_id" ~ '^[0-9]{12}$');
ALTER TABLE "contract" ADD CONSTRAINT "contract_cloud_account_id" CHECK ("cloud_account_id" IS NULL OR "cloud_account_id" ~ '^[0-9]{12}$');
ALTER TABLE "cloud_sync_run" ADD CONSTRAINT "cloud_sync_run_kind" CHECK ("kind" IN ('RESOURCES', 'BILL'));
