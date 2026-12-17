-- AlterEnum
ALTER TYPE "PeriodicCheckTask" ADD VALUE 'ACCOUNT_REVIEW';

-- AlterTable
ALTER TABLE "periodic_check" ADD COLUMN     "counts" JSONB;
