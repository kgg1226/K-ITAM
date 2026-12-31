-- 종료일 미발표 릴리스(eolFrom null)를 null 로 저장한다(03-decisions 13-417 ④ · 리뷰 R-373)
ALTER TABLE "os_eol" ALTER COLUMN "eol_date" DROP NOT NULL;
