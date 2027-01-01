-- 이미 폐기한 자산에 남은 반출 기록 · 실사 미확인 표시 · 관리 책임 이관 대기를 비운다(03-decisions 13-428 · 리뷰 R-385).
-- 이 판부터는 폐기와 같은 트랜잭션에서 비운다(docs/flows/lifecycle "함께 종료하는 기록"). 비우기 전 값은 각 자산의 폐기 이벤트에 남아 있다.

-- 이관 대기가 끝나므로 그 자산의 이관 요청 알림을 처리 완료로 둔다(03-decisions 13-28 과 같은 규칙)
UPDATE "notification_log" n
SET "resolved_at" = now()
FROM "asset" a
WHERE n."kind" = 'MANAGER_TRANSFER'
  AND n."resolved_at" IS NULL
  AND n."target_id" = a."id"::text
  AND a."op_status" = 'DISPOSED'
  AND a."manager_pending_id" IS NOT NULL;

UPDATE "asset"
SET "carry_out_at" = NULL,
    "carry_out_reason" = NULL,
    "carry_out_memo" = NULL,
    "carry_out_approver_id" = NULL,
    "carry_in_due_at" = NULL,
    "audit_unchecked" = false,
    "manager_pending_id" = NULL,
    "version" = "version" + 1
WHERE "op_status" = 'DISPOSED'
  AND ("carry_out_at" IS NOT NULL
    OR "carry_in_due_at" IS NOT NULL
    OR "audit_unchecked"
    OR "manager_pending_id" IS NOT NULL);
