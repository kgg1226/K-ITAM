-- 정보 공개 범위(단계 U-4, 07-permissions "정보 공개 범위", 02-data-model app_setting).
-- 저장값이 없으면 모듈이 선언한 기본값을 쓴다 — 그래서 빈 객체로 시작한다. 비용 정보는 모두 기본 숨김이다(03-decisions 7-6).
ALTER TABLE "app_setting" ADD COLUMN "visibility" JSONB NOT NULL DEFAULT '{}';

-- 값은 객체여야 한다 — 배열 · 문자열이 들어가면 읽는 쪽이 모든 정보를 기본값으로 본다.
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_visibility_object_check" CHECK (jsonb_typeof("visibility") = 'object');
