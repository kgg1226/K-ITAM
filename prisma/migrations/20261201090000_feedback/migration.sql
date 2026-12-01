-- 의견(02-data-model "feedback", 03-flows 24, 03-decisions 13-71 · 13-75 · 13-111 ~ 13-115, 리뷰 R-46).
-- 로그인한 누구나 적고 최고 관리자가 의견함에서 상태를 바꾼다. feedback 모듈(층 1)의 표다.
-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('BUG', 'DEFECT', 'FEATURE', 'SECURITY');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE', 'REJECTED');

-- CreateTable
CREATE TABLE "feedback" (
    "id" UUID NOT NULL,
    "no" SERIAL NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "title" TEXT NOT NULL,
    "happened" TEXT NOT NULL,
    "expected" TEXT,
    "screen_path" TEXT,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'RECEIVED',
    "reject_reason" TEXT,
    "issue_url" TEXT,
    "writer_user_id" TEXT NOT NULL,
    "writer_job" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feedback_no_key" ON "feedback"("no");

-- CreateIndex
CREATE INDEX "feedback_status_created_at_idx" ON "feedback"("status", "created_at");


-- 길이 — 화면 · api 의 상한과 같다(제목 120 · 본문 두 칸 2,000 · 화면 경로 200 · 반려 사유 200, 03-flows 24).
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_lengths" CHECK (
  char_length("title") BETWEEN 1 AND 120
  AND char_length("happened") BETWEEN 1 AND 2000
  AND ("expected" IS NULL OR char_length("expected") <= 2000)
  AND ("screen_path" IS NULL OR char_length("screen_path") <= 200)
);

-- 반려는 사유가 있고, 다른 상태는 사유가 비어 있다(03-decisions 13-113). 지난 사유는 change_log 에 남는다.
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_reject_reason" CHECK (
  ("status" = 'REJECTED') = ("reject_reason" IS NOT NULL)
  AND ("reject_reason" IS NULL OR char_length("reject_reason") BETWEEN 1 AND 200)
);

-- 보안 의견은 공개 이슈로 올리지 않는다 — 이슈 주소도 Git 작업 등록 상태도 없다(03-decisions 13-75 · 13-115).
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_security_private" CHECK (
  "kind" <> 'SECURITY' OR ("issue_url" IS NULL AND "status" <> 'GIT_REGISTERED')
);
