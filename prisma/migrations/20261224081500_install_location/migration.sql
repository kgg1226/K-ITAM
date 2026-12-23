-- 설치 위치 목록(02-data-model `install_location`, 03-decisions 13-316 · 리뷰 R-268)
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'INSTALL_LOCATION_REVIEW';

CREATE TABLE "install_location" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "protected_zone" BOOLEAN,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "install_location_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "install_location_name_key" ON "install_location"("name");

-- 기존 자유 글: 앞뒤 공백을 지운 글이 같은 값끼리 한 위치로(보호구역 비움 = "확인 필요"). 빈 값은 키를 지워 "위치 미지정"
UPDATE "asset"
   SET "attrs" = CASE
       WHEN btrim("attrs"->>'install_location') = '' THEN "attrs" - 'install_location'
       ELSE jsonb_set("attrs", '{install_location}', to_jsonb(left(btrim("attrs"->>'install_location'), 60)))
     END
 WHERE jsonb_typeof("attrs"->'install_location') = 'string';

INSERT INTO "install_location" ("id", "name")
SELECT gen_random_uuid(), v.name
  FROM (SELECT DISTINCT "attrs"->>'install_location' AS name FROM "asset"
         WHERE jsonb_typeof("attrs"->'install_location') = 'string') v;
