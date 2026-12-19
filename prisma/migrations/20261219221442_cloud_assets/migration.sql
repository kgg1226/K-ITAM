-- CreateTable
CREATE TABLE "cloud_resource" (
    "provider" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "arn" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "tags" JSONB NOT NULL DEFAULT '{}',
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_resource_pkey" PRIMARY KEY ("provider","resource_id")
);

-- CreateTable
CREATE TABLE "cloud_missing" (
    "asset_id" UUID NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cloud_missing_pkey" PRIMARY KEY ("asset_id")
);

-- CreateTable
CREATE TABLE "cloud_sync_run" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ok" BOOLEAN NOT NULL,
    "resources" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "missing" INTEGER NOT NULL DEFAULT 0,
    "same" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,

    CONSTRAINT "cloud_sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cloud_sync_run_started_at_idx" ON "cloud_sync_run"("started_at");

-- AddForeignKey
ALTER TABLE "cloud_missing" ADD CONSTRAINT "cloud_missing_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
