-- 관리 책임자와 할당 · 해제 요청(단계 U-5, 02-data-model "software" · "asset" · "account_request", 03-flows 21).
-- 관리 책임자 칸은 퇴사해도 비우지 않는다(사람 행은 지우지 않으므로 RESTRICT). 이관 대기 칸은 03-decisions 8-3.
-- 직무 기본 라이선스 요청의 칸(source · job_role_id)과 비워 둘 수 있는 requested_by 는 U-8 이 더한다.


-- CreateEnum
CREATE TYPE "AccountRequestKind" AS ENUM ('ASSIGN', 'RELEASE');

-- CreateEnum
CREATE TYPE "AccountRequestStatus" AS ENUM ('PENDING', 'DONE', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "manager_id" UUID,
ADD COLUMN     "manager_pending_id" UUID;

-- AlterTable
ALTER TABLE "software" ADD COLUMN     "manager_id" UUID,
ADD COLUMN     "manager_pending_id" UUID;

-- CreateTable
CREATE TABLE "account_request" (
    "id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "plan_id" UUID,
    "person_id" UUID NOT NULL,
    "account_id" UUID,
    "kind" "AccountRequestKind" NOT NULL,
    "reason" TEXT,
    "status" "AccountRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handled_by" TEXT,
    "handled_at" TIMESTAMP(3),
    "handle_note" TEXT,

    CONSTRAINT "account_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_request_software_id_status_idx" ON "account_request"("software_id", "status");

-- CreateIndex
CREATE INDEX "account_request_person_id_idx" ON "account_request"("person_id");

-- CreateIndex
CREATE INDEX "account_request_account_id_idx" ON "account_request"("account_id");

-- CreateIndex
CREATE INDEX "asset_manager_id_idx" ON "asset"("manager_id");

-- CreateIndex
CREATE INDEX "asset_manager_pending_id_idx" ON "asset"("manager_pending_id");

-- CreateIndex
CREATE INDEX "software_manager_id_idx" ON "software"("manager_id");

-- CreateIndex
CREATE INDEX "software_manager_pending_id_idx" ON "software"("manager_pending_id");

-- AddForeignKey
ALTER TABLE "software" ADD CONSTRAINT "software_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software" ADD CONSTRAINT "software_manager_pending_id_fkey" FOREIGN KEY ("manager_pending_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_plan_id_software_id_fkey" FOREIGN KEY ("plan_id", "software_id") REFERENCES "license_plan"("id", "software_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "software_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_manager_pending_id_fkey" FOREIGN KEY ("manager_pending_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 같은 사람 · 소프트웨어 · 종류의 대기 요청은 하나 — 두 번 누르면 이미 있다고 알린다(02-data-model)
CREATE UNIQUE INDEX "account_request_one_pending" ON "account_request"("person_id", "software_id", "kind") WHERE "status" = 'PENDING';

-- 해제 요청은 거둘 계정을 가리킨다(05-questions U5-5)
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_release_account_check" CHECK ("kind" = 'ASSIGN' OR "account_id" IS NOT NULL);

-- 대기 중이면 처리 시각이 없고, 끝났으면 있다 — 처리했는데 언제인지 모르는 줄이 남지 않게
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_handled_check" CHECK (("status" = 'PENDING') = ("handled_at" IS NULL));

-- 지금 관리 책임자에게 다시 이관을 걸지 않는다 — 확인할 것이 없다
ALTER TABLE "software" ADD CONSTRAINT "software_manager_pending_check" CHECK ("manager_pending_id" IS NULL OR "manager_pending_id" IS DISTINCT FROM "manager_id");
ALTER TABLE "asset" ADD CONSTRAINT "asset_manager_pending_check" CHECK ("manager_pending_id" IS NULL OR "manager_pending_id" IS DISTINCT FROM "manager_id");
