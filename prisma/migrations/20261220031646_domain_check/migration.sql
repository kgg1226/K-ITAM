-- CreateTable
CREATE TABLE "domain_check" (
    "asset_id" UUID NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT true,
    "rdap" BOOLEAN,
    "checked_at" TIMESTAMP(3),
    "ok_at" TIMESTAMP(3),
    "fail_since" TIMESTAMP(3),
    "fail_reason" TEXT,

    CONSTRAINT "domain_check_pkey" PRIMARY KEY ("asset_id")
);

-- CreateIndex
CREATE INDEX "domain_check_fail_since_idx" ON "domain_check"("fail_since");

-- AddForeignKey
ALTER TABLE "domain_check" ADD CONSTRAINT "domain_check_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
