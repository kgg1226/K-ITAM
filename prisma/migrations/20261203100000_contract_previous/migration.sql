-- 리뷰 R-72 — 계약 갱신 사슬(03-decisions 13-166, 02-data-model "contract" previousId).
-- 이 계약이 이어 받은 앞 계약. 빈 값 허용 — 기존 계약은 비어 있고, 수정 화면 "이전 계약" 으로 잇는다.
-- 앞 계약을 지우면 이 칸만 빈다(ON DELETE SET NULL). 같은 대상 · 자기 자신 아님 · 고리 없음은 service 가 본다.

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "previous_id" UUID;

-- CreateIndex
CREATE INDEX "contract_previous_id_idx" ON "contract"("previous_id");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_previous_id_fkey" FOREIGN KEY ("previous_id") REFERENCES "contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
