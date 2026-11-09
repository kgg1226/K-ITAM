-- 단계 8 — attachment.s3_key → file_key (02-data-model "attachment", 2026-11-08).
-- 열쇠는 FileStore 의 것이다. 지금은 DB(stored_file), 나중에 S3.
-- Prisma 는 이름 바꾸기를 지우고 새로 만들기로 내므로(남은 값이 사라진다) 손으로 고쳤다.
ALTER TABLE "attachment" RENAME COLUMN "s3_key" TO "file_key";
