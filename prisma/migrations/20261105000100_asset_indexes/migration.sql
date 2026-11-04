-- 시리얼은 값이 있는 행에서만 유일함.
-- SaaS 계정이나 소모품처럼 시리얼이 없는 자산을 여러 건 등록할 수 있어야 함.
CREATE UNIQUE INDEX "asset_serial_key"
  ON "asset" ("serial")
  WHERE "serial" IS NOT NULL;

-- 분류별 속성 조회용. attrs 안의 키를 조건으로 거는 질의가 이 인덱스를 씀.
CREATE INDEX "asset_attrs_gin"
  ON "asset"
  USING GIN ("attrs");
