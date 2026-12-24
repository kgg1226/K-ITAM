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

-- 위치로 묶이지 않은 옛 글(02-data-model `asset.installLocationLegacy`, 13-316 ③ 보완)
ALTER TABLE "asset" ADD COLUMN "install_location_legacy" VARCHAR(200);

-- 기존 자유 글(13-316 ③ · 보완 2026-12-24): 앞뒤 공백을 지운 글이 같은 자산이 둘 이상이면 한 위치(보호구역 비움 = "확인 필요").
-- 그 글을 쓴 자산이 한 대뿐이면 위치를 만들지 않고 키를 지워 "위치 미지정", 원래 글은 install_location_legacy 에. 빈 값도 키를 지운다
CREATE TEMP TABLE "_shared_location" AS
SELECT btrim("attrs"->>'install_location') AS t
  FROM "asset"
 WHERE jsonb_typeof("attrs"->'install_location') = 'string' AND btrim("attrs"->>'install_location') <> ''
 GROUP BY 1
HAVING count(*) >= 2;

UPDATE "asset"
   SET "install_location_legacy" = left(btrim("attrs"->>'install_location'), 200)
 WHERE jsonb_typeof("attrs"->'install_location') = 'string'
   AND btrim("attrs"->>'install_location') <> ''
   AND btrim("attrs"->>'install_location') NOT IN (SELECT t FROM "_shared_location");

UPDATE "asset"
   SET "attrs" = CASE
       WHEN btrim("attrs"->>'install_location') IN (SELECT t FROM "_shared_location")
         THEN jsonb_set("attrs", '{install_location}', to_jsonb(left(btrim("attrs"->>'install_location'), 60)))
       ELSE "attrs" - 'install_location'
     END
 WHERE jsonb_typeof("attrs"->'install_location') = 'string';

INSERT INTO "install_location" ("id", "name")
SELECT gen_random_uuid(), v.name
  FROM (SELECT DISTINCT left(t, 60) AS name FROM "_shared_location") v;

DROP TABLE "_shared_location";
