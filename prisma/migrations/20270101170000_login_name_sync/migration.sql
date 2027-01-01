-- 로그인 계정의 이름을 임직원 명단과 일치시키고, 저장하지 않기로 한 사진 주소를 비우고, 이미 파기한 사람의 회사 계정 연결을 삭제한다
-- (03-decisions 13-438 · 리뷰 R-397). 이 판부터는 이름 변경 · 첫 로그인 · 파기가 같은 트랜잭션에서 처리한다(docs/flows/directory 18).

-- ① personId 로 연결된 계정 — 명단의 이름으로
UPDATE "user" u
SET "name" = p."name"
FROM "person" p
WHERE u."personId" = p."id"::text
  AND u."name" <> p."name";

-- ② personId 가 빈 계정 — 같은 이메일(대소문자 무시)의 사람이 정확히 한 명일 때만. 명단에 없는 계정(설치 직후의 기본 계정 등)은 그대로
UPDATE "user" u
SET "name" = p."name"
FROM "person" p
WHERE u."personId" IS NULL
  AND LOWER(u."email") = LOWER(p."email")
  AND u."name" <> p."name"
  AND (SELECT COUNT(*) FROM "person" q WHERE LOWER(q."email") = LOWER(u."email")) = 1;

-- ③ 사진 주소 — 사용하는 화면이 없다
UPDATE "user" SET "image" = NULL WHERE "image" IS NOT NULL;

-- ④ 이미 파기한 계정(이메일이 disposed-…@disposed.invalid)의 공급자 연결 — 다시 입사한 사람의 회사 계정 로그인이 이 계정에 연결되지 않게
DELETE FROM "account" a
USING "user" u
WHERE a."userId" = u."id"
  AND a."providerId" <> 'credential'
  AND u."email" LIKE 'disposed-%@disposed.invalid';
