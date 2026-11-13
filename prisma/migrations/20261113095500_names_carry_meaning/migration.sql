-- 이름이 그 상태의 뜻을 담게 고친다(rulebook 06-glossary "이름은 뜻을 담는다", 2026-11-13).
--
-- 값과 칸의 **이름만** 바꾼다. 행의 내용도, 제약의 뜻도, 인덱스의 조건도 그대로다.
-- 부분 유니크의 조건(`status <> 'CLOSED'`)과 CHECK(`owner_id` 를 보는 것)는 값과 칸을 이름이 아니라
-- 번호로 물고 있어 새 이름을 따라온다 — 버려도 되는 DB(PostgreSQL 18.6)에서 돌려 확인했다.
-- 자산 이력(asset_event 의 before·after)과 변경 이력에 남은 옛 글자는 고치지 않는다. 이력은 고치지 않는다.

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
