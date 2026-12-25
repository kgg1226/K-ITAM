-- 숨긴 확인 필요 줄(02-data-model people_sync_hidden, 03-decisions 13-357 ⑦ · 리뷰 411)
-- AlterEnum
ALTER TYPE "PeopleSyncCheckReason" ADD VALUE 'NO_ORG';

-- CreateTable
CREATE TABLE "people_sync_hidden" (
    "person_id" UUID NOT NULL,
    "reason" "PeopleSyncCheckReason" NOT NULL,
    "hidden_at" TIMESTAMP(3) NOT NULL,
    "hidden_by" TEXT,

    CONSTRAINT "people_sync_hidden_pkey" PRIMARY KEY ("person_id","reason")
);

-- AddForeignKey
ALTER TABLE "people_sync_hidden" ADD CONSTRAINT "people_sync_hidden_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

