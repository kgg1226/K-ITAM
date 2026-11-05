-- AlterTable
ALTER TABLE "person" ADD COLUMN     "job_role_id" UUID;

-- CreateTable
CREATE TABLE "job_role" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "cia_c" INTEGER NOT NULL DEFAULT 1,
    "cia_i" INTEGER NOT NULL DEFAULT 1,
    "cia_a" INTEGER NOT NULL DEFAULT 1,
    "order" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_role_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_role_name_key" ON "job_role"("name");

-- CreateIndex
CREATE INDEX "person_job_role_id_idx" ON "person"("job_role_id");

-- AddForeignKey
ALTER TABLE "person" ADD CONSTRAINT "person_job_role_id_fkey" FOREIGN KEY ("job_role_id") REFERENCES "job_role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
