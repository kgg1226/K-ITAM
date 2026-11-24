-- 공용계정 책임자의 이관 대기 칸(02-data-model software_account `sharedAccountResponsiblePendingId`, 03-decisions 8-3, 단계 U-5b).
-- AlterTable
ALTER TABLE "software_account" ADD COLUMN     "shared_account_responsible_pending_id" UUID;

-- CreateIndex
CREATE INDEX "software_account_shared_account_responsible_pending_id_idx" ON "software_account"("shared_account_responsible_pending_id");

-- AddForeignKey
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_shared_account_responsible_pending_id_fkey" FOREIGN KEY ("shared_account_responsible_pending_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 이관 대기는 지금 책임자와 같은 사람일 수 없다 — 자산 · 소프트웨어의 대기 칸과 같은 규칙(03-decisions 8-3, 단계 U-5b)
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_responsible_pending_check"
  CHECK ("shared_account_responsible_pending_id" IS NULL OR "shared_account_responsible_pending_id" IS DISTINCT FROM "shared_account_responsible_id");

-- 개인 계정에는 이관 대기가 없다 — 책임자는 공용 계정에만 있다(02-data-model software_account)
ALTER TABLE "software_account" ADD CONSTRAINT "software_account_responsible_pending_shared_check"
  CHECK ("shared_account_responsible_pending_id" IS NULL OR "is_shared");
