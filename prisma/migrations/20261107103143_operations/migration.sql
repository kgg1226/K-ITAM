-- 단계 7 운영 기능 — 분실(asset_event.note), 실사(audit_*), CSV 가져오기(import_*, asset_event.batch_id), 파일 저장소(stored_file).
-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('READY', 'APPLIED', 'DISCARDED', 'REVERTED');

-- CreateEnum
CREATE TYPE "ConflictMatch" AS ENUM ('ASSET_NO_ONLY', 'SERIAL_ONLY', 'DIFFERENT_ASSETS');

-- CreateEnum
CREATE TYPE "AuditRoundStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AuditItemStatus" AS ENUM ('PENDING', 'CHECKED', 'MISSING', 'ESCALATED');

-- AlterTable
ALTER TABLE "asset_event" ADD COLUMN     "batch_id" UUID,
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "stored_file" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "file_key" TEXT,
    "status" "ImportStatus" NOT NULL DEFAULT 'READY',
    "uploaded_by" TEXT NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_by" TEXT,
    "applied_at" TIMESTAMP(3),
    "row_count" INTEGER NOT NULL,
    "created_count" INTEGER,
    "updated_count" INTEGER,
    "unchanged_count" INTEGER,
    "conflict_count" INTEGER,
    "error_count" INTEGER,
    "reverted_by" TEXT,
    "reverted_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_conflict" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "row_no" INTEGER NOT NULL,
    "match_type" "ConflictMatch" NOT NULL,
    "field" TEXT NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "action" TEXT NOT NULL DEFAULT 'SKIPPED',

    CONSTRAINT "import_conflict_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_round" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "AuditRoundStatus" NOT NULL DEFAULT 'OPEN',
    "opened_by" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" TEXT,
    "closed_at" TIMESTAMP(3),
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "checked_count" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "audit_round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_item" (
    "id" UUID NOT NULL,
    "round_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "status" "AuditItemStatus" NOT NULL DEFAULT 'PENDING',
    "checked_by" TEXT,
    "checked_at" TIMESTAMP(3),
    "grace_until" TIMESTAMP(3),
    "escalated_at" TIMESTAMP(3),

    CONSTRAINT "audit_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stored_file_key_key" ON "stored_file"("key");

-- CreateIndex
CREATE INDEX "import_batch_uploaded_at_idx" ON "import_batch"("uploaded_at");

-- CreateIndex
CREATE INDEX "import_conflict_batch_id_row_no_idx" ON "import_conflict"("batch_id", "row_no");

-- CreateIndex
CREATE INDEX "audit_round_opened_at_idx" ON "audit_round"("opened_at");

-- CreateIndex
CREATE INDEX "audit_item_status_grace_until_idx" ON "audit_item"("status", "grace_until");

-- CreateIndex
CREATE UNIQUE INDEX "audit_item_round_id_asset_id_key" ON "audit_item"("round_id", "asset_id");

-- CreateIndex
CREATE INDEX "asset_event_batch_id_idx" ON "asset_event"("batch_id");

-- AddForeignKey
ALTER TABLE "import_conflict" ADD CONSTRAINT "import_conflict_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_item" ADD CONSTRAINT "audit_item_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "audit_round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_item" ADD CONSTRAINT "audit_item_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 열린 실사 회차는 하나뿐(03-flows 9). Prisma 에 부분 인덱스 문법이 없어 직접 적는다.
-- 스키마에 흔적이 없으므로 이후 migrate dev 가 DROP 을 제안하면 지우고 이 줄을 되살린다(rulebook 02-data).
CREATE UNIQUE INDEX "audit_round_open_key" ON "audit_round" ("status") WHERE "status" = 'OPEN';
