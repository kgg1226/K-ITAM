-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('LOSS', 'MALWARE', 'LEAK', 'CARRY', 'OTHER');

-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "incident_kind" "IncidentKind";

-- 13-286 이전 사고는 분실이다(02-data-model `asset.incidentKind`) — 판정 대기 · 분실 확정 자산을 LOSS 로 채운다
UPDATE "asset" SET "incident_kind" = 'LOSS' WHERE "incident_status" <> 'NONE';
