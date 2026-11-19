-- 퇴사자의 로그인 계정 막기와 파기(묶음 F, 03-flows 18 · 03-decisions 5-3 (가) · F-1, 02-data-model).
-- 표와 색인을 **더하기만** 한다 — 이름을 바꾸거나 지우는 문장이 없다(05-operations "배포", R-19). 구 이미지도 이 스키마에서 돈다.
-- user 표에는 손대지 않는다. user_id 는 외래 키 없이 user.id 를 적는다 — user 는 Better Auth 가 다시 만드는 표다.

-- 1 · 로그인을 막은 계정. 줄이 있으면 비밀번호가 맞아도 로그인을 거부한다. 한 계정에 한 줄.
CREATE TABLE "login_lock" (
    "user_id" TEXT NOT NULL,
    "person_id" UUID,
    "reason" TEXT NOT NULL,
    "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by" TEXT,

    CONSTRAINT "login_lock_pkey" PRIMARY KEY ("user_id")
);

-- 2 · 한 사람은 한 번만 파기한다. 지금까지 이 표에 쓰는 코드가 없었으므로(03-decisions 5-3) 겹친 줄이 없다.
CREATE UNIQUE INDEX "person_disposal_person_id_key" ON "person_disposal"("person_id");
