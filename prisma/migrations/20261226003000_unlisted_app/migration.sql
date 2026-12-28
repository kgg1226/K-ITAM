-- CreateTable
CREATE TABLE "unlisted_app" (
    "provider" "SeatProvider" NOT NULL,
    "app_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "user_count" INTEGER NOT NULL DEFAULT 0,
    "all_users" BOOLEAN NOT NULL DEFAULT false,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "software_id" UUID,
    "linked_at" TIMESTAMP(3),
    "linked_by" TEXT,
    "excluded_at" TIMESTAMP(3),
    "excluded_by" TEXT,

    CONSTRAINT "unlisted_app_pkey" PRIMARY KEY ("provider","app_key")
);

-- CreateTable
CREATE TABLE "unlisted_app_run" (
    "id" UUID NOT NULL,
    "provider" "SeatProvider" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "apps" INTEGER NOT NULL DEFAULT 0,
    "linked" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,

    CONSTRAINT "unlisted_app_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "unlisted_app_software_id_idx" ON "unlisted_app"("software_id");

-- CreateIndex
CREATE INDEX "unlisted_app_run_provider_at_idx" ON "unlisted_app_run"("provider", "at");

-- AddForeignKey
ALTER TABLE "unlisted_app" ADD CONSTRAINT "unlisted_app_software_id_fkey" FOREIGN KEY ("software_id") REFERENCES "software"("id") ON DELETE SET NULL ON UPDATE CASCADE;

