-- 회수한 뒤 수리 중(03-decisions 13-435 · 리뷰 R-394). 초기화 필요에서 수리 입고하면 참, 수리를 완료하면 거짓이다.
ALTER TABLE "asset" ADD COLUMN "repair_after_return" BOOLEAN NOT NULL DEFAULT false;

-- 이미 수리 중인 자산: 마지막 수리 입고 이력의 변경 전 운영 상태가 초기화 필요이거나, 사용자가 퇴사했으면 참
UPDATE "asset" a SET "repair_after_return" = true
WHERE a."op_status" = 'REPAIR'
  AND (
    (SELECT e."before"->>'opStatus' FROM "asset_event" e
      WHERE e."asset_id" = a."id" AND e."type" = 'REPAIR_IN'
      ORDER BY e."occurred_at" DESC LIMIT 1) = 'WIPE_REQUIRED'
    OR EXISTS (SELECT 1 FROM "person" p WHERE p."id" = a."holder_id" AND p."status" = 'LEFT')
  );

-- 수리 중이 아닌 자산에서는 참일 수 없다(02-data-model `asset.repairAfterReturn`)
ALTER TABLE "asset" ADD CONSTRAINT "asset_repair_after_return_check" CHECK (NOT "repair_after_return" OR "op_status" = 'REPAIR');
