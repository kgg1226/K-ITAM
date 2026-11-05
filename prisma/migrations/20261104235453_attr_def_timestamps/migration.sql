/*
  Warnings:

  - Added the required column `updated_at` to the `attr_def` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "attr_def" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL;
