-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OpStatus" AS ENUM ('IN_USE', 'WIPE_PENDING', 'IN_STOCK', 'REPAIR', 'DISPOSED');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('NONE', 'SUSPECT_LOST', 'INVESTIGATING', 'LOST');

-- CreateEnum
CREATE TYPE "CiaSource" AS ENUM ('INHERITED', 'MANUAL');

-- CreateEnum
CREATE TYPE "LoginResult" AS ENUM ('SUCCESS', 'FAIL', 'BLOCKED');

-- CreateEnum
CREATE TYPE "PersonStatus" AS ENUM ('ACTIVE', 'LEAVE', 'LEFT');

-- CreateTable
CREATE TABLE "asset" (
    "id" UUID NOT NULL,
    "asset_no" TEXT NOT NULL,
    "serial" TEXT,
    "name" TEXT NOT NULL,
    "class_id" UUID,
    "attrs" JSONB NOT NULL DEFAULT '{}',
    "op_status" "OpStatus" NOT NULL DEFAULT 'IN_STOCK',
    "incident_status" "IncidentStatus" NOT NULL DEFAULT 'NONE',
    "audit_flag" BOOLEAN NOT NULL DEFAULT false,
    "warranty_until" DATE,
    "eol_until" DATE,
    "holder_id" UUID,
    "cia_c" INTEGER NOT NULL DEFAULT 1,
    "cia_i" INTEGER NOT NULL DEFAULT 1,
    "cia_a" INTEGER NOT NULL DEFAULT 1,
    "cia_source" "CiaSource" NOT NULL DEFAULT 'INHERITED',
    "inherited_from" UUID,
    "model" TEXT,
    "os_product" TEXT,
    "os_release" TEXT,
    "os_edition" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_event" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "actor_id" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL DEFAULT 'ui',

    CONSTRAINT "asset_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_log" (
    "id" UUID NOT NULL,
    "user_id" TEXT,
    "attempted_id" TEXT,
    "ip" TEXT NOT NULL,
    "user_agent" TEXT,
    "session_hash" TEXT,
    "result" "LoginResult" NOT NULL,
    "fail_reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission_change" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "changed_by" TEXT NOT NULL,
    "before_role" TEXT,
    "after_role" TEXT NOT NULL,
    "reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_allowlist" (
    "id" UUID NOT NULL,
    "cidr" TEXT NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ip_allowlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT NOT NULL DEFAULT 'SUPERADMIN',
    "pending_until" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "notice_muted_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ip_setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org" (
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "org_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "org_id" UUID,
    "status" "PersonStatus" NOT NULL DEFAULT 'ACTIVE',
    "retain_until" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachment" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "contract_id" UUID,
    "s3_key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_log" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "target_id" TEXT,
    "channel" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3),
    "result" TEXT NOT NULL,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_disposal" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "retained_until" DATE NOT NULL,
    "disposed_at" TIMESTAMP(3) NOT NULL,
    "disposed_by" TEXT NOT NULL,
    "method" TEXT NOT NULL,

    CONSTRAINT "person_disposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "companyName" TEXT NOT NULL DEFAULT '회사명',
    "logo_s3_key" TEXT,
    "asset_no_format" TEXT NOT NULL DEFAULT '{분류}-{YYYY}-{seq:4}',
    "asset_no_seq" INTEGER NOT NULL DEFAULT 0,
    "notify_channels" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_setting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_asset_no_key" ON "asset"("asset_no");

-- CreateIndex
CREATE INDEX "asset_op_status_idx" ON "asset"("op_status");

-- CreateIndex
CREATE INDEX "asset_holder_id_idx" ON "asset"("holder_id");

-- CreateIndex
CREATE INDEX "asset_os_product_os_release_os_edition_idx" ON "asset"("os_product", "os_release", "os_edition");

-- CreateIndex
CREATE INDEX "asset_attrs_gin" ON "asset" USING GIN ("attrs" jsonb_ops);

-- CreateIndex
CREATE INDEX "asset_event_asset_id_occurred_at_idx" ON "asset_event"("asset_id", "occurred_at");

-- CreateIndex
CREATE INDEX "login_log_at_idx" ON "login_log"("at");

-- CreateIndex
CREATE INDEX "login_log_ip_at_idx" ON "login_log"("ip", "at");

-- CreateIndex
CREATE INDEX "permission_change_user_id_at_idx" ON "permission_change"("user_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "person_email_key" ON "person"("email");

-- CreateIndex
CREATE INDEX "person_org_id_idx" ON "person"("org_id");

-- CreateIndex
CREATE INDEX "person_status_idx" ON "person"("status");

-- CreateIndex
CREATE INDEX "attachment_asset_id_idx" ON "attachment"("asset_id");

-- CreateIndex
CREATE INDEX "notification_log_kind_created_at_idx" ON "notification_log"("kind", "created_at");

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_holder_id_fkey" FOREIGN KEY ("holder_id") REFERENCES "person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_event" ADD CONSTRAINT "asset_event_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org" ADD CONSTRAINT "org_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "org"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person" ADD CONSTRAINT "person_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_disposal" ADD CONSTRAINT "person_disposal_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
