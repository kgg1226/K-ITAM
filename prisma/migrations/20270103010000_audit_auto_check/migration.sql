-- 실사 자동 확인의 근거(docs/flows/inventory-audit "자동 확인", 03-decisions 13-469 · 리뷰 R-435).
-- PC 관리 프로그램에 최근 접속한 기기를 시스템이 확인할 때 공급자와 그때의 마지막 접속 시각을 항목에 보관한다 — 접속 시각은 매일 갱신되므로.
ALTER TABLE "audit_item" ADD COLUMN "auto_provider" TEXT;
ALTER TABLE "audit_item" ADD COLUMN "auto_seen_at" TIMESTAMP(3);
-- 둘은 함께 저장하고, 자동으로 확인한 항목은 확인자가 비어 있다
ALTER TABLE "audit_item" ADD CONSTRAINT "audit_item_auto_check" CHECK (
  ("auto_provider" IS NULL AND "auto_seen_at" IS NULL)
  OR ("auto_provider" IN ('INTUNE', 'JAMF') AND "auto_seen_at" IS NOT NULL AND "checked_by" IS NULL AND "status" = 'CHECKED')
);
