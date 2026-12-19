-- CreateTable
CREATE TABLE "endpoint_status" (
    "asset_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "os_name" TEXT,
    "os_version" TEXT,
    "encrypted" BOOLEAN,
    "compliant" BOOLEAN,
    "last_seen_at" TIMESTAMP(3),
    "collected_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "endpoint_status_pkey" PRIMARY KEY ("asset_id")
);

-- CreateTable
CREATE TABLE "endpoint_collect_run" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ok" BOOLEAN NOT NULL,
    "devices" INTEGER NOT NULL DEFAULT 0,
    "matched" INTEGER NOT NULL DEFAULT 0,
    "changed" INTEGER NOT NULL DEFAULT 0,
    "noncompliant" INTEGER NOT NULL DEFAULT 0,
    "unmatched" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,

    CONSTRAINT "endpoint_collect_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "endpoint_collect_run_started_at_idx" ON "endpoint_collect_run"("started_at");

-- AddForeignKey
ALTER TABLE "endpoint_status" ADD CONSTRAINT "endpoint_status_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
