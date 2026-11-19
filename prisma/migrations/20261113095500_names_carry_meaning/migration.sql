-- 이름이 그 상태의 뜻을 담게 고친다(rulebook 06-glossary "이름은 뜻을 담는다", 2026-11-13).
--
-- 값과 칸의 **이름만** 바꾼다. 행의 내용도, 제약의 뜻도, 인덱스의 조건도 그대로다.
-- 부분 유니크의 조건(`status <> 'CLOSED'`)과 CHECK(`owner_id` 를 보는 것)는 값과 칸을 이름이 아니라
-- 번호로 물고 있어 새 이름을 따라온다 — 버려도 되는 DB(PostgreSQL 18.6)에서 돌려 확인했다.
-- 자산 이력(asset_event 의 before·after)과 변경 이력에 남은 옛 글자는 고치지 않는다. 이력은 고치지 않는다.
--
-- **본보기로 삼지 않는다.** 이름을 한 번에 바꾸면 구 이미지가 이 스키마에서 돌지 못한다(05-operations "배포").
-- 운영 DB 가 생기기 전이라 그 제약을 적용하지 않았다. EC2 에 실제 데이터가 들어간 뒤에는 이름 변경도 두 번에 나눈다.

-- 1 · 계정 상태: CLOSED → RELEASED. 화면의 "해제됨", 단추 "해제", 동작 releaseAccount 와 같은 말이다.
ALTER TYPE "AccountStatus" RENAME VALUE 'CLOSED' TO 'RELEASED';

-- 2 · 운영 상태: WIPE_PENDING → WIPE_REQUIRED. 화면의 "초기화 필요" — 기다리는 것이 아니라 해야 하는 것이다.
ALTER TYPE "OpStatus" RENAME VALUE 'WIPE_PENDING' TO 'WIPE_REQUIRED';

-- 3 · 임직원 상태: LEAVE → ON_LEAVE. 휴직이다. LEFT(퇴사)와 한 글자 차이였다.
ALTER TYPE "PersonStatus" RENAME VALUE 'LEAVE' TO 'ON_LEAVE';

-- 4 · 실사 미확인 표시: audit_flag → audit_unchecked. "표시" 가 무엇의 표시인지 이름에 없었다.
ALTER TABLE "asset" RENAME COLUMN "audit_flag" TO "audit_unchecked";

-- 5 · 공용계정 책임자: owner_id → shared_account_responsible_id. owner 는 "소유자" 로 읽혔다.
--     인덱스와 외래키의 이름도 Prisma 가 그 칸에서 기대하는 이름으로 함께 바꾼다.
ALTER TABLE "software_account" RENAME COLUMN "owner_id" TO "shared_account_responsible_id";
ALTER INDEX "software_account_owner_id_idx" RENAME TO "software_account_shared_account_responsible_id_idx";
ALTER TABLE "software_account" RENAME CONSTRAINT "software_account_owner_id_fkey" TO "software_account_shared_account_responsible_id_fkey";

-- 6 · 칸 이름을 따라가지 않은 제약 이름 둘(리뷰 13 R-20). 칸은 바뀌었는데 제약 이름에 옛 말이 남았다.
ALTER TABLE "software_account" RENAME CONSTRAINT "software_account_shared_owner" TO "software_account_shared_responsible";

--     NOT NULL 제약에 이름이 붙는 것은 PostgreSQL 18 부터다(`asset_audit_flag_not_null`). 17 까지는 그런
--     객체가 없어 RENAME CONSTRAINT 가 실패한다. 있을 때만 바꾼다 — 18(개발·EC2)과 17 에서 둘 다 돌려 확인했다.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'asset'::regclass AND conname = 'asset_audit_flag_not_null'
  ) THEN
    ALTER TABLE "asset" RENAME CONSTRAINT "asset_audit_flag_not_null" TO "asset_audit_unchecked_not_null";
  END IF;
END $$;
