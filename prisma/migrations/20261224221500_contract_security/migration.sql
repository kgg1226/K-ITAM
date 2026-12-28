-- 외부 계약 보안 조항 확인 기록 · 연 1회 외부자 보안 이행 점검(03-flows 44 · 26 "외부자 보안 이행 점검 줄", 03-decisions 13-323 · 리뷰 R-275).
-- 다시 기록하면 새 줄, 지난 줄은 남는다. 해당 없음은 사유가 있어야 한다(CHECK contract_security_reason).
-- CreateEnum
CREATE TYPE "ContractSecurityResult" AS ENUM ('INCLUDED', 'GENERAL', 'NONE', 'NOT_NEEDED');

-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'VENDOR_SECURITY_REVIEW';

-- CreateTable
CREATE TABLE "contract_security" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "checked_on" DATE NOT NULL,
    "result" "ContractSecurityResult" NOT NULL,
    "memo" TEXT,
    "file_key" TEXT,
    "filename" TEXT,
    "size" INTEGER,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_security_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_security_contract_id_checked_on_idx" ON "contract_security"("contract_id", "checked_on");

-- AddForeignKey
ALTER TABLE "contract_security" ADD CONSTRAINT "contract_security_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 해당 없음(NOT_NEEDED)은 사유 필수 — service 가 먼저 막고 DB 가 받친다
ALTER TABLE "contract_security" ADD CONSTRAINT "contract_security_reason" CHECK ("result" <> 'NOT_NEEDED' OR ("memo" IS NOT NULL AND length(btrim("memo")) > 0));
