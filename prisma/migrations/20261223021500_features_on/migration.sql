-- 기능 켜고 끄기(03-flows 37, 03-decisions 13-339 · 13-341 · 리뷰 R-287) — 켠 기능 중 끌 수 있는 것의 목록.
-- 업데이트 설치처의 처음 값(13-341 ⑥ "기록이 하나라도 있는 기능은 켠 채로"): 이 열이 생길 때 끌 수 있는 기능은 모두
-- 운영 묶음이고 운영 묶음은 처음 설치 때도 켜므로, 기존 행도 기본값(모두 켬)으로 채운다 — 쓰던 화면이 사라지지 않는다.
-- 보안과 심사 기능을 더하는 PR 은 자기 마이그레이션에서 그 기능의 기록이 있으면 이 목록에 더한다(02-data-model).
ALTER TABLE "app_setting" ADD COLUMN     "features_on" TEXT[] DEFAULT ARRAY['monthly-export', 'inventory-audit', 'eol', 'network-map', 'feedback']::TEXT[];
