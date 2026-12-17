-- CreateEnum
CREATE TYPE "AccessLocationStatus" AS ENUM ('OK', 'UNCONFIRMED', 'UNKNOWN', 'REVIEWED');

-- CreateEnum
CREATE TYPE "AccessReviewResult" AS ENUM ('APPROVED', 'ISSUE');

-- CreateEnum
CREATE TYPE "AccessNoticeMethod" AS ENUM ('NOTICE', 'MAIL', 'SIGNED', 'OTHER');

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "access_location_city_check" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "access_location_enabled_at" TIMESTAMP(3),
ADD COLUMN     "access_location_notice_date" DATE,
ADD COLUMN     "access_location_notice_file_key" TEXT,
ADD COLUMN     "access_location_notice_filename" TEXT,
ADD COLUMN     "access_location_notice_method" "AccessNoticeMethod";

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "work_location_id" UUID;

-- CreateTable
CREATE TABLE "access_location" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "person_id" UUID NOT NULL,
    "asset_id" UUID,
    "ip" VARCHAR(45) NOT NULL,
    "country" CHAR(2),
    "city" VARCHAR(80),
    "work_location_id" UUID,
    "status" "AccessLocationStatus" NOT NULL,
    "abroad" BOOLEAN NOT NULL DEFAULT false,
    "review_result" "AccessReviewResult",
    "review_memo" VARCHAR(500),
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "import_batch_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_location" (
    "id" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "country" CHAR(2) NOT NULL,
    "city" VARCHAR(60),
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_location_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_location_at_idx" ON "access_location"("at");

-- CreateIndex
CREATE INDEX "access_location_asset_id_idx" ON "access_location"("asset_id");

-- CreateIndex
CREATE INDEX "access_location_status_idx" ON "access_location"("status");

-- CreateIndex
CREATE UNIQUE INDEX "access_location_person_id_at_ip_key" ON "access_location"("person_id", "at", "ip");

-- CreateIndex
CREATE UNIQUE INDEX "work_location_name_key" ON "work_location"("name");

-- AddForeignKey
ALTER TABLE "access_location" ADD CONSTRAINT "access_location_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_location" ADD CONSTRAINT "access_location_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_location" ADD CONSTRAINT "access_location_work_location_id_fkey" FOREIGN KEY ("work_location_id") REFERENCES "work_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person" ADD CONSTRAINT "person_work_location_id_fkey" FOREIGN KEY ("work_location_id") REFERENCES "work_location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
