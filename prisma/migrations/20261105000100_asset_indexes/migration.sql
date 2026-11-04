-- 시리얼은 값이 있는 행에서만 유일함.
-- SaaS 계정이나 소모품처럼 시리얼이 없는 자산을 여러 건 등록할 수 있어야 함.
-- 부분 유니크 인덱스는 Prisma 문법으로 선언할 수 없어 여기에 직접 적음.
CREATE UNIQUE INDEX "asset_serial_key"
  ON "asset" ("serial")
  WHERE "serial" IS NOT NULL;
