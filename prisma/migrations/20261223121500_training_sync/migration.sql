-- CreateEnum
CREATE TYPE "PersonRecordSource" AS ENUM ('MANUAL', 'IMPORT', 'SYNC');

-- CreateEnum
CREATE TYPE "TrainingSyncKind" AS ENUM ('TRAINING', 'PLEDGE');

-- CreateEnum
CREATE TYPE "TrainingSyncProvider" AS ENUM ('XAPI', 'DOCUSIGN');

-- AlterTable
ALTER TABLE "security_pledge" ADD COLUMN     "external_id" VARCHAR(80),
ADD COLUMN     "provider" "TrainingSyncProvider",
ADD COLUMN     "source" "PersonRecordSource" NOT NULL DEFAULT 'MANUAL';

-- AlterTable
ALTER TABLE "training_completion" ADD COLUMN     "provider" "TrainingSyncProvider",
ADD COLUMN     "source" "PersonRecordSource" NOT NULL DEFAULT 'IMPORT';

-- CreateTable
CREATE TABLE "training_sync_run" (
    "id" UUID NOT NULL,
    "kind" "TrainingSyncKind" NOT NULL,
    "provider" "TrainingSyncProvider" NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "received" INTEGER NOT NULL DEFAULT 0,
    "matched" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "unknown" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" VARCHAR(16),

    CONSTRAINT "training_sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_sync_unknown" (
    "id" UUID NOT NULL,
    "kind" "TrainingSyncKind" NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "training_sync_unknown_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "training_sync_run_kind_started_at_idx" ON "training_sync_run"("kind", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "training_sync_unknown_kind_email_key" ON "training_sync_unknown"("kind", "email");

-- CreateIndex
CREATE UNIQUE INDEX "security_pledge_provider_external_id_key" ON "security_pledge"("provider", "external_id");

