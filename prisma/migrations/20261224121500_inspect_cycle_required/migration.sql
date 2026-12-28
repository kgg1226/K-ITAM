-- 보호설비 점검 주기 필수(03-decisions 13-354 · 리뷰 R-298). 스키마는 바뀌지 않고 데이터만 고친다.
-- ② 를 ① 보다 먼저 — 필수를 켜기 전에 빈 값을 채워, 빈 자산이 있으면 필수 전환을 막는 규칙(13-60 · 13-69)에 걸리지 않게 한다.
-- R298-DATA-START
-- 점검 주기 속성을 가진 분류(물려받음 포함)의 폐기하지 않은 자산 중 값이 빈 것 → 이력 한 줄(행위자 시스템) 뒤 "분기"
CREATE TEMP TABLE "_r298_target" AS
WITH RECURSIVE "tree" AS (
  SELECT c."id" FROM "classification" c WHERE EXISTS (SELECT 1 FROM "attr_def" d WHERE d."class_id" = c."id" AND d."key" = 'inspect_cycle')
  UNION
  SELECT c."id" FROM "classification" c JOIN "tree" t ON c."parent_id" = t."id"
)
SELECT a."id", a."attrs"->'inspect_cycle' AS "old"
  FROM "asset" a
 WHERE a."class_id" IN (SELECT "id" FROM "tree")
   AND a."op_status" <> 'DISPOSED'
   AND (a."attrs"->'inspect_cycle' IS NULL OR jsonb_typeof(a."attrs"->'inspect_cycle') = 'null'
        OR (jsonb_typeof(a."attrs"->'inspect_cycle') = 'string' AND btrim(a."attrs"->>'inspect_cycle') = ''));

INSERT INTO "asset_event" ("id", "asset_id", "type", "before", "after", "actor_id", "source")
SELECT gen_random_uuid(), t."id", 'INSPECT_CYCLE_DEFAULT',
       jsonb_build_object('inspect_cycle', COALESCE(t."old", 'null'::jsonb)), jsonb_build_object('inspect_cycle', '분기'), NULL, 'system'
  FROM "_r298_target" t;

UPDATE "asset" a
   SET "attrs" = jsonb_set(COALESCE(a."attrs", '{}'::jsonb), '{inspect_cycle}', to_jsonb('분기'::text)),
       "version" = a."version" + 1, "updated_at" = CURRENT_TIMESTAMP
 WHERE a."id" IN (SELECT "id" FROM "_r298_target");

DROP TABLE "_r298_target";

-- ① 이미 템플릿을 적용한 분류의 점검 주기를 필수로
UPDATE "attr_def" SET "required" = true, "version" = "version" + 1 WHERE "key" = 'inspect_cycle' AND "required" = false;
-- R298-DATA-END
