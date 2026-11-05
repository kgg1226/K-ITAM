-- 4-B 리뷰 반영. 플랜 없는 개인 계정이 한 사람에게 여럿 생기는 것을 막는다.
--
-- 기존 부분 유니크 (software_id, person_id, plan_id) 는 plan_id 가 NULL 이면 걸리지 않는다
-- (Postgres 기본). 그래서 같은 사람에게 관리 전용 계정을 둘 만들 수 있었다.
-- NULLS NOT DISTINCT 를 쓰면 공용계정(person_id NULL)끼리 충돌하므로 쓰지 않고,
-- 플랜 없는 개인 계정만 겨냥한 인덱스를 따로 둔다.
CREATE UNIQUE INDEX "software_account_one_plan_less"
  ON "software_account" ("software_id", "person_id")
  WHERE "plan_id" IS NULL AND "person_id" IS NOT NULL AND "status" <> 'CLOSED';

-- 바로잡음: 20261105055210_account_cost 의 주석은 "환불은 note 로 적는다" 였으나,
-- 설계는 **음수 결제 행으로 남긴다** 로 정해졌다(docs/design/02-data-model.md 의 payment).
-- 그래서 amount_krw 에는 음수 CHECK 가 없다. 그 주석은 낡은 것이다.
