-- AlterTable SavingsVehicle (expand-and-contract safe default)
ALTER TABLE "SavingsVehicle" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SavingsVehicle_userId_isArchived_sortOrder_idx" ON "SavingsVehicle"("userId", "isArchived", "sortOrder");
