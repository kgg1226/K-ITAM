-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'TRAINING_REVIEW';

-- CreateTable
CREATE TABLE "security_pledge" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "signed_on" DATE NOT NULL,
    "file_key" TEXT,
    "filename" TEXT,
    "size" INTEGER,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_pledge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_completion" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "completed_on" DATE NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_completion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "security_pledge_person_id_idx" ON "security_pledge"("person_id");

-- CreateIndex
CREATE INDEX "training_completion_completed_on_idx" ON "training_completion"("completed_on");

-- CreateIndex
CREATE UNIQUE INDEX "training_completion_person_id_completed_on_key" ON "training_completion"("person_id", "completed_on");

-- AddForeignKey
ALTER TABLE "security_pledge" ADD CONSTRAINT "security_pledge_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_completion" ADD CONSTRAINT "training_completion_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
