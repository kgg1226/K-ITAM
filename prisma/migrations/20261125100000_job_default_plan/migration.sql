-- 직무 기본 라이선스와 임직원 상세(단계 U-8, 03-decisions 7-7 · 7-9, 05-questions U8-1 ~ U8-4).
-- job_default_plan(account 의 표) · software.companyWide · account_request 의 source · jobRoleId · 비워 둘 수 있는 requestedBy ·
-- person.jobAssignedAt · app_setting 의 ciaCriteria · jobDefaultRequestsFrom.

-- CreateEnum
CREATE TYPE "AccountRequestSource" AS ENUM ('SELF', 'JOB_DEFAULT');

-- AlterTable
ALTER TABLE "account_request" ADD COLUMN     "job_role_id" UUID,
ADD COLUMN     "source" "AccountRequestSource" NOT NULL DEFAULT 'SELF',
ALTER COLUMN "requested_by" DROP NOT NULL;

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "cia_criteria" JSONB,
ADD COLUMN     "job_default_requests_from" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "job_assigned_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "software" ADD COLUMN     "company_wide" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "job_default_plan" (
    "job_role_id" UUID NOT NULL,
    "software_id" UUID NOT NULL,
    "plan_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_default_plan_pkey" PRIMARY KEY ("job_role_id","software_id")
);

-- CreateIndex
CREATE INDEX "job_default_plan_software_id_idx" ON "job_default_plan"("software_id");

-- CreateIndex
CREATE INDEX "account_request_source_status_idx" ON "account_request"("source", "status");

-- AddForeignKey
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "job_role"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_default_plan" ADD CONSTRAINT "job_default_plan_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "job_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_default_plan" ADD CONSTRAINT "job_default_plan_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_default_plan" ADD CONSTRAINT "job_default_plan_plan_id_software_id_fkey" FOREIGN KEY ("plan_id", "software_id") REFERENCES "license_plan"("id", "software_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 시스템이 만든 JOB_DEFAULT 만 요청한 사람이 비어 있다. 임직원의 요청(SELF)은 늘 요청한 계정이 있다.
ALTER TABLE "account_request" ADD CONSTRAINT "account_request_requested_by_of_self"
  CHECK ("source" = 'JOB_DEFAULT' OR "requested_by" IS NOT NULL);

-- (사람 · 소프트웨어 · 직무)의 JOB_DEFAULT 는 취소가 아닌 것 하나만(02-data-model, 05-questions U8-2 (가)).
-- 거절 · 처리한 줄이 남아 같은 직무로 다시 만들지 않고, 퇴사 되돌리기 · 직무 되돌림으로 취소된 뒤에는 다시 만든다.
-- Prisma 스키마로 적을 수 없는 조건부 유일성이라 여기 둔다(account_request_one_pending 과 같다).
CREATE UNIQUE INDEX "account_request_one_job_default" ON "account_request"("person_id", "software_id", "job_role_id")
  WHERE "source" = 'JOB_DEFAULT' AND "status" <> 'CANCELLED';

-- 직무가 이미 있는 사람은 등록 시각을 직무 지정 시각으로 본다(02-data-model person.jobAssignedAt).
-- 자동 요청은 꺼진 채로 시작하고(jobDefaultRequestsFrom 비어 있음), 켠 시각 이후에 직무가 정해진 사람만 대상이라 이 값으로 요청이 쏟아지지 않는다.
UPDATE "person" SET "job_assigned_at" = "created_at" WHERE "job_role_id" IS NOT NULL;
