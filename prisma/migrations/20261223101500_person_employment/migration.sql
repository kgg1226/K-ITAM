-- 외부 인력 고용 형태 · 소속 업체 · 종료 예정일(02-data-model person, 03-decisions 13-300 · 리뷰 R-254)
-- CreateEnum
CREATE TYPE "PersonEmployment" AS ENUM ('EMPLOYEE', 'EXTERNAL');

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "employment" "PersonEmployment" NOT NULL DEFAULT 'EMPLOYEE',
ADD COLUMN     "ends_on" DATE,
ADD COLUMN     "vendor" VARCHAR(60);
