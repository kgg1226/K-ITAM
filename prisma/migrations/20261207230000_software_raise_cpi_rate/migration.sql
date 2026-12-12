-- 리뷰 R-101 — 내년 소프트웨어 예상 비용(03-decisions 13-189, 02-data-model "software" expectedRaisePct · "cpi_rate").
-- 관리자가 적은 내년 예상 인상률(%): 소수 한 자리, −50 ~ 100. 기존 소프트웨어는 비어 있다(자동으로 정한다).
-- 소비자물가 상승률: 달마다 한 줄(유니크 period), 수집 작업 cpi-collect 가 쓴다.

-- AlterTable
ALTER TABLE "software" ADD COLUMN     "expected_raise_pct" DECIMAL(4,1);

-- CreateTable
CREATE TABLE "cpi_rate" (
    "id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "rate" DECIMAL(5,1) NOT NULL,
    "source" TEXT NOT NULL,
    "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cpi_rate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cpi_rate_period_key" ON "cpi_rate"("period");

-- 범위는 service 가 먼저 보고, DB 도 막는다(문법으로 선언할 수 없는 제약 — 02-data "부분 인덱스" 와 같은 길)
ALTER TABLE "software" ADD CONSTRAINT "software_expected_raise_pct_check"
  CHECK ("expected_raise_pct" IS NULL OR ("expected_raise_pct" BETWEEN -50 AND 100));
