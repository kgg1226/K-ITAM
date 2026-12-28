-- 동시 로그인 한 사람 한 세션 · 멀티 디바이스(03-flows 1 · 03-decisions 13-348 · 리뷰 R-292).
-- passkey: Better Auth 패스키 플러그인 표(칸 이름은 플러그인 그대로). device_key: 등록 기기(기기 등록 키 공개키). device_code: 기기 등록 코드(해시만).
-- app_setting.multi_device: 멀티 디바이스 켜짐. login_log: 결과 ENDED(앱이 세션을 끝냄) · device_key_id.

-- AlterEnum
ALTER TYPE "LoginResult" ADD VALUE 'ENDED';

-- AlterTable
ALTER TABLE "app_setting" ADD COLUMN     "multi_device" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "login_log" ADD COLUMN     "device_key_id" TEXT;

-- CreateTable
CREATE TABLE "passkey" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "publicKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialID" TEXT NOT NULL,
    "counter" INTEGER NOT NULL,
    "deviceType" TEXT NOT NULL,
    "backedUp" BOOLEAN NOT NULL,
    "transports" TEXT,
    "createdAt" TIMESTAMP(3),
    "aaguid" TEXT,

    CONSTRAINT "passkey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_key" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "passkey_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,

    CONSTRAINT "device_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_code" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_code_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "passkey_userId_idx" ON "passkey"("userId");

-- CreateIndex
CREATE INDEX "passkey_credentialID_idx" ON "passkey"("credentialID");

-- CreateIndex
CREATE INDEX "device_key_user_id_idx" ON "device_key"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_code_code_hash_key" ON "device_code"("code_hash");

-- CreateIndex
CREATE INDEX "device_code_user_id_idx" ON "device_code"("user_id");

-- AddForeignKey
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
