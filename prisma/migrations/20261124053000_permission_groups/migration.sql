-- 단계 U-3 권한 그룹(03-decisions U-7 · 7-1 · 7-8 · 8-2, 02-data-model "권한 그룹 넷" · "permission_change" · "ip_restricted_user",
-- 03-flows 22 "권한 부여와 로그인 계정", 05-questions U3-1 · U3-4 · U3-5).
--
-- permission_change 의 옛 칸 셋(user_id · before_role · after_role)을 지운다. 지우는 문장이 든 마이그레이션이지만
-- **이 표를 읽거나 쓰는 코드가 지금까지 없었다**(05-questions U3-4) — 구 이미지도 이 스키마에서 돈다.
-- 이름을 바꾸는 문장(RENAME)은 없다 — 새 칸을 더하고, 옮겨 적고, 옛 칸을 지운다(05-operations "배포").
-- user 표는 칸을 더하지 않는다. 값만 고친다(role 'ADMIN' → 'USER', personId 채우기).

-- 1 · 권한 그룹 넷과 IP 제한 대상 ---------------------------------------------------------------

CREATE TABLE "perm_group" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "built_in" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "perm_group_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "perm_group_name_key" ON "perm_group"("name");

-- area 는 07-permissions "권한 항목" 의 코드 열셋(core/domain/auth/ctx.ts 의 AREAS). 철자가 틀린 항목은 아무 판정에도
-- 걸리지 않아 조용히 권한이 사라지므로 DB 가 막는다(02-data-model). 항목의 최고 단계는 service 가 막는다.
CREATE TABLE "perm_group_grant" (
    "group_id" UUID NOT NULL,
    "area" TEXT NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "perm_group_grant_pkey" PRIMARY KEY ("group_id","area"),
    CONSTRAINT "perm_group_grant_area_check" CHECK ("area" IN ('asset','loss','software','cost','export','directory','job_grade','classification','change_log','login_log','company','notify','access_security')),
    CONSTRAINT "perm_group_grant_level_check" CHECK ("level" BETWEEN 1 AND 3)
);
ALTER TABLE "perm_group_grant" ADD CONSTRAINT "perm_group_grant_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "perm_group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 소속 인원이 있는 그룹은 지울 수 없다 — 외래 키가 RESTRICT 로 막는다(02-data-model).
CREATE TABLE "user_perm_group" (
    "user_id" TEXT NOT NULL,
    "group_id" UUID NOT NULL,
    "assigned_by" TEXT,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_perm_group_pkey" PRIMARY KEY ("user_id","group_id")
);
CREATE INDEX "user_perm_group_group_id_idx" ON "user_perm_group"("group_id");
ALTER TABLE "user_perm_group" ADD CONSTRAINT "user_perm_group_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "perm_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "user_perm_grant" (
    "user_id" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "granted_by" TEXT NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_perm_grant_pkey" PRIMARY KEY ("user_id","area"),
    CONSTRAINT "user_perm_grant_area_check" CHECK ("area" IN ('asset','loss','software','cost','export','directory','job_grade','classification','change_log','login_log','company','notify','access_security')),
    CONSTRAINT "user_perm_grant_level_check" CHECK ("level" BETWEEN 1 AND 3)
);

CREATE TABLE "ip_restricted_user" (
    "user_id" TEXT NOT NULL,
    "added_by" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ip_restricted_user_pkey" PRIMARY KEY ("user_id")
);

-- 2 · permission_change 넓히기(05-questions U3-4) -------------------------------------------------

ALTER TABLE "permission_change"
    ADD COLUMN "kind" TEXT,
    ADD COLUMN "target_user_id" TEXT,
    ADD COLUMN "target_group_id" UUID,
    ADD COLUMN "before" JSONB,
    ADD COLUMN "after" JSONB,
    ADD COLUMN "source" TEXT NOT NULL DEFAULT 'USER';

-- 기존 행은 kind = ROLE 로 옮기고 before · after 에 { "role": … } 를 넣는다(02-data-model). 사유가 빈 옛 줄은 빈 채로 둘 수 없다.
UPDATE "permission_change" SET
    "kind" = 'ROLE',
    "target_user_id" = "user_id",
    "before" = CASE WHEN "before_role" IS NULL THEN NULL ELSE jsonb_build_object('role', "before_role") END,
    "after" = jsonb_build_object('role', "after_role"),
    "reason" = COALESCE(NULLIF(btrim("reason"), ''), '(옛 기록 — 사유 없음)');

ALTER TABLE "permission_change"
    ALTER COLUMN "kind" SET NOT NULL,
    ALTER COLUMN "after" SET NOT NULL,
    ALTER COLUMN "reason" SET NOT NULL,
    ALTER COLUMN "changed_by" DROP NOT NULL;

DROP INDEX "permission_change_user_id_at_idx";
ALTER TABLE "permission_change"
    DROP COLUMN "user_id",
    DROP COLUMN "before_role",
    DROP COLUMN "after_role";
CREATE INDEX "permission_change_at_idx" ON "permission_change"("at");
CREATE INDEX "permission_change_target_user_id_at_idx" ON "permission_change"("target_user_id", "at");

ALTER TABLE "permission_change"
    ADD CONSTRAINT "permission_change_kind_check" CHECK ("kind" IN ('ROLE','GROUP_MEMBER','GROUP_GRANT','USER_GRANT','VISIBILITY','IP_RESTRICT','SUPERADMIN','MANAGER')),
    ADD CONSTRAINT "permission_change_source_check" CHECK ("source" IN ('USER','SYSTEM')),
    -- changedBy 는 source = SYSTEM 일 때만 비운다(02-data-model). 사람이 한 변경에 바꾼 사람이 빠지지 않게.
    ADD CONSTRAINT "permission_change_changed_by_check" CHECK ("source" = 'SYSTEM' OR "changed_by" IS NOT NULL),
    ADD CONSTRAINT "permission_change_reason_check" CHECK (btrim("reason") <> '');

-- 3 · 기본 그룹 "자산 담당자" 와 ADMIN 옮기기(07-permissions "권한 항목과 단계" 의 자산 담당자 기본값, 05-questions U3-1) ----

INSERT INTO "perm_group" ("id", "name", "description", "built_in", "updated_at")
VALUES (gen_random_uuid(), '자산 담당자', '자산 · 소프트웨어 · 조직 정보를 등록하고 수정하는 담당자', true, CURRENT_TIMESTAMP);

-- 1 조회 · 2 수정 · 3 삭제. login_log · access_security 는 없음이라 줄을 두지 않는다.
INSERT INTO "perm_group_grant" ("group_id", "area", "level")
SELECT g."id", v.area, v.level
FROM "perm_group" g
CROSS JOIN (VALUES
    ('asset', 3), ('loss', 2), ('software', 3), ('cost', 1), ('export', 2), ('directory', 3),
    ('job_grade', 3), ('classification', 3), ('change_log', 1), ('company', 1), ('notify', 1)
) AS v(area, level)
WHERE g."name" = '자산 담당자';

-- 옮긴 사실을 사람마다 한 줄씩 남긴다(03-flows 22). 시스템이 한 일이라 changed_by 가 비고 source = SYSTEM 이다.
INSERT INTO "user_perm_group" ("user_id", "group_id", "assigned_by")
SELECT u."id", g."id", NULL
FROM "user" u CROSS JOIN "perm_group" g
WHERE u."role" = 'ADMIN' AND g."name" = '자산 담당자';

INSERT INTO "permission_change" ("id", "kind", "target_user_id", "target_group_id", "before", "after", "reason", "changed_by", "source")
SELECT gen_random_uuid(), 'GROUP_MEMBER', u."id", g."id",
       jsonb_build_object('role', 'ADMIN'),
       jsonb_build_object('role', 'USER', 'group', g."name"),
       '역할을 권한 그룹으로 옮김', NULL, 'SYSTEM'
FROM "user" u CROSS JOIN "perm_group" g
WHERE u."role" = 'ADMIN' AND g."name" = '자산 담당자';

UPDATE "user" SET "role" = 'USER' WHERE "role" = 'ADMIN';

-- 4 · 로그인 계정과 사람 잇기(05-questions U3-5) — 같은 이메일(대소문자 무시)의 재직자(ACTIVE · ON_LEAVE)로 한 번 채운다.
-- 그 뒤에는 requireCtx() 가 메모리의 ctx 에만 채우고 저장하지 않는다. "권한 부여" 로 만든 계정은 처음부터 채운다.
UPDATE "user" u SET "personId" = p."id"::text
FROM "person" p
WHERE u."personId" IS NULL
  AND lower(p."email") = lower(u."email")
  AND p."status" IN ('ACTIVE', 'ON_LEAVE');
