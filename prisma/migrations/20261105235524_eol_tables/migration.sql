-- CreateEnum
CREATE TYPE "EolVerdict" AS ENUM ('UPGRADE', 'REPLACE', 'HOLD');

-- AlterTable
ALTER TABLE "contract" ALTER COLUMN "archived_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "fx_rate" ALTER COLUMN "collected_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "notification_log" ALTER COLUMN "next_try_at" SET DATA TYPE TIMESTAMP(3);

-- CreateTable
CREATE TABLE "os_eol" (
    "id" UUID NOT NULL,
    "product" TEXT NOT NULL,
    "release" TEXT NOT NULL,
    "edition" TEXT NOT NULL DEFAULT '',
    "label" TEXT NOT NULL,
    "eol_date" DATE NOT NULL,
    "policy_link" TEXT,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "os_eol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hw_support" (
    "id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "max_os" TEXT NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hw_support_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eol_review" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "verdict" "EolVerdict" NOT NULL,
    "os_product" TEXT NOT NULL,
    "os_release" TEXT NOT NULL,
    "os_edition" TEXT NOT NULL DEFAULT '',
    "confirmed_by" UUID NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "eol_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "os_eol_product_release_idx" ON "os_eol"("product", "release");

-- CreateIndex
CREATE UNIQUE INDEX "os_eol_key" ON "os_eol"("product", "release", "edition");

-- CreateIndex
CREATE UNIQUE INDEX "hw_support_model_key" ON "hw_support"("model");

-- CreateIndex
CREATE INDEX "eol_review_asset_id_confirmed_at_idx" ON "eol_review"("asset_id", "confirmed_at");

-- AddForeignKey
ALTER TABLE "eol_review" ADD CONSTRAINT "eol_review_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
