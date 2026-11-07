-- 단계 4 에서 손으로 쓴 두 마이그레이션이 시각 칸을 TIMESTAMPTZ 로 만들었다
-- (20261105073000_contract_archive · 20261105091500_contract_fx). 스키마는 DateTime(= timestamp(3))
-- 이므로 다음 migrate dev 가 되돌리는 ALTER 를 남의 마이그레이션에 끼워 넣는다(07-pitfalls 46).
-- 적용된 마이그레이션은 고치지 않고 앞으로 가는 정정으로 맞춘다(rulebook 02-data).
--
-- USING ... AT TIME ZONE 'UTC' 를 명시한다. 생략하면 세션 TimeZone 으로 바뀌어,
-- 세션이 Asia/Seoul 인 DB 에서는 값이 9시간 밀린다. Prisma 는 timestamp 칸에 UTC 를 적는다.
ALTER TABLE "contract" ALTER COLUMN "archived_at" SET DATA TYPE TIMESTAMP(3) USING "archived_at" AT TIME ZONE 'UTC';
ALTER TABLE "fx_rate" ALTER COLUMN "collected_at" SET DATA TYPE TIMESTAMP(3) USING "collected_at" AT TIME ZONE 'UTC';
