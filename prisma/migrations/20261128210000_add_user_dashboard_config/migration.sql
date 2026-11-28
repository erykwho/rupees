-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dashboardConfigJson" JSONB;
