-- 리뷰 R-54 — 사람의 직책(03-decisions 13-99, 02-data-model "person" title).
-- 자유 입력, 비워도 됨(null), 40자. 이름 옆 보조 글 "조직 · 직책" 으로 같은 이름의 사람을 가른다. 기존 사람은 비어 있다.

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "title" VARCHAR(40);
