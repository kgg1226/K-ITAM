/*
  Warnings:

  - You are about to drop the column `notice_muted_at` on the `ip_setting` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "ip_setting" DROP COLUMN "notice_muted_at";
