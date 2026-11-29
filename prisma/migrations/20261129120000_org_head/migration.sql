-- 조직장(02-data-model org, 03-decisions 13-43, 단계 U-12e 둘째 PR).
-- 비울 수 있다 — 지금 있는 조직은 모두 비어 있고, 조직 "수정" 에서 그 조직에 바로 속한 재직자 가운데 고른다.
-- 조직장이 퇴사하거나 다른 조직으로 옮기면 directory 가 같은 트랜잭션에서 비운다(03-flows 6 · 18).
-- AlterTable
ALTER TABLE "org" ADD COLUMN     "head_id" UUID;

-- CreateIndex
CREATE INDEX "org_head_id_idx" ON "org"("head_id");

-- 사람 행은 지우지 않지만(파기도 가리기만 한다) 끊어진 참조가 남지 않게 SET NULL.
-- AddForeignKey
ALTER TABLE "org" ADD CONSTRAINT "org_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "person"("id") ON DELETE SET NULL ON UPDATE CASCADE;
