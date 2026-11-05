-- 계약 보관. 삭제 대신 목록에서 치우는 길이다 — docs/design/03-flows.md 12.
-- 해지(terminated_at)와 역할이 다르다. 보관은 표시만 바꾸고 비용 숫자는 그대로 남는다.
ALTER TABLE "contract" ADD COLUMN "archived_at" TIMESTAMPTZ;
CREATE INDEX "contract_archived_at_idx" ON "contract" ("archived_at");
