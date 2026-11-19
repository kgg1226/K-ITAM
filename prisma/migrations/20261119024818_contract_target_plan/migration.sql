-- 계약이 소프트웨어의 한 플랜만 덮을 수 있게 한다(04-usage-feedback 13, 02-data-model contract_target).
-- 칸을 **더하기만** 한다 — 이름을 바꾸거나 지우는 문장이 없다(05-operations "배포", R-19). 구 이미지도 이 스키마에서 돈다.
-- license_plan 은 바뀌지 않는다. 복합 외래키가 기대는 (id, software_id) 유니크는 이미 있다.

-- 1 · 칸. 비우면 지금처럼 소프트웨어 전체의 계약이다.
ALTER TABLE "contract_target" ADD COLUMN     "plan_id" UUID;

-- 2 · 플랜으로 계약을 찾는 길(플랜별 갱신일, 플랜 삭제의 외래키 검사).
CREATE INDEX "contract_target_plan_id_idx" ON "contract_target"("plan_id");

-- 3 · 같은 소프트웨어의 플랜만. 다른 소프트웨어의 플랜을 적으면 DB 가 막는다.
--     Restrict — 이 플랜을 가리키는 계약이 있으면 플랜을 지울 수 없다.
ALTER TABLE "contract_target" ADD CONSTRAINT "contract_target_plan_id_software_id_fkey" FOREIGN KEY ("plan_id", "software_id") REFERENCES "license_plan"("id", "software_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4 · 플랜이 있으면 소프트웨어도 있어야 한다. 복합 외래키는 칸 하나가 비면 검사하지 않는다(MATCH SIMPLE) —
--     이것이 없으면 소프트웨어 없이 플랜만 적힌 행(또는 자산 대상에 플랜)이 들어간다.
ALTER TABLE "contract_target" ADD CONSTRAINT "contract_target_plan_needs_software" CHECK ("plan_id" IS NULL OR "software_id" IS NOT NULL);
