-- 단계 6 접근 통제. block·device_cookie 는 core 에 둔다 — proxy 와 로그인 훅이 읽는다(02-data-model).
-- AlterTable
ALTER TABLE "ip_setting" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "login_log" ADD COLUMN     "device_id" UUID,
ADD COLUMN     "new_device" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "block" (
    "id" UUID NOT NULL,
    "ip" TEXT NOT NULL,
    "user_id" TEXT,
    "reason" TEXT NOT NULL,
    "blocked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "permanent" BOOLEAN NOT NULL DEFAULT false,
    "released_by" TEXT,
    "released_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_cookie" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_cookie_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "block_ip_idx" ON "block"("ip");

-- CreateIndex
CREATE INDEX "block_blocked_at_idx" ON "block"("blocked_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_cookie_token_hash_key" ON "device_cookie"("token_hash");

-- CreateIndex
CREATE INDEX "device_cookie_user_id_idx" ON "device_cookie"("user_id");

-- AddForeignKey
ALTER TABLE "login_log" ADD CONSTRAINT "login_log_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device_cookie"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 살아 있는 차단은 IP 당 하나(03-flows 3). Prisma 에 부분 인덱스 문법이 없어 직접 적는다.
-- 스키마에 흔적이 없으므로 이후 migrate dev 가 DROP 을 제안하면 지우고 이 줄을 되살린다(rulebook 02-data).
CREATE UNIQUE INDEX "block_ip_active_key" ON "block" ("ip") WHERE "released_at" IS NULL;
