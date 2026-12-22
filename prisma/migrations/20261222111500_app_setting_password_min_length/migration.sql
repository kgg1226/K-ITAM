-- 비밀번호 최소 길이 설정(03-decisions 13-338, 리뷰 R-285). 기본 15, 범위 8 ~ 64 — 범위는 서비스가 먼저 보고, DB 도 막는다.
ALTER TABLE "app_setting" ADD COLUMN "password_min_length" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_password_min_length_check" CHECK ("password_min_length" BETWEEN 8 AND 64);
