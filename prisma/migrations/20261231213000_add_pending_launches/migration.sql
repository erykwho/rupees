-- CreateEnum
CREATE TYPE "PendingLaunchSource" AS ENUM ('MANUAL', 'CONTRIBUTION_PLAN', 'TAX_AWARE');

-- CreateEnum
CREATE TYPE "PendingSavingsMode" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER', 'YIELD_ADJUSTMENT');

-- CreateTable
CREATE TABLE "PendingTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "type" "TransactionType" NOT NULL DEFAULT 'BUY',
    "quantity" DECIMAL(18,8) NOT NULL,
    "unitPrice" DECIMAL(18,6) NOT NULL,
    "totalAmount" DECIMAL(18,4) NOT NULL,
    "fixedIncomeRate" DECIMAL(8,4),
    "scheduledDate" TIMESTAMP(3),
    "source" "PendingLaunchSource" NOT NULL DEFAULT 'MANUAL',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PendingTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingSavingsMovement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "PendingSavingsMode" NOT NULL,
    "goalId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "destGoalId" TEXT,
    "destVehicleId" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "scheduledDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PendingSavingsMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PendingTransaction_userId_createdAt_idx" ON "PendingTransaction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PendingTransaction_assetId_idx" ON "PendingTransaction"("assetId");

-- CreateIndex
CREATE INDEX "PendingSavingsMovement_userId_createdAt_idx" ON "PendingSavingsMovement"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PendingSavingsMovement_goalId_idx" ON "PendingSavingsMovement"("goalId");

-- CreateIndex
CREATE INDEX "PendingSavingsMovement_vehicleId_idx" ON "PendingSavingsMovement"("vehicleId");

-- CreateIndex
CREATE INDEX "PendingSavingsMovement_destGoalId_idx" ON "PendingSavingsMovement"("destGoalId");

-- CreateIndex
CREATE INDEX "PendingSavingsMovement_destVehicleId_idx" ON "PendingSavingsMovement"("destVehicleId");

-- AddForeignKey
ALTER TABLE "PendingTransaction" ADD CONSTRAINT "PendingTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingTransaction" ADD CONSTRAINT "PendingTransaction_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSavingsMovement" ADD CONSTRAINT "PendingSavingsMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSavingsMovement" ADD CONSTRAINT "PendingSavingsMovement_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "SavingsGoal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSavingsMovement" ADD CONSTRAINT "PendingSavingsMovement_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "SavingsVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSavingsMovement" ADD CONSTRAINT "PendingSavingsMovement_destGoalId_fkey" FOREIGN KEY ("destGoalId") REFERENCES "SavingsGoal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSavingsMovement" ADD CONSTRAINT "PendingSavingsMovement_destVehicleId_fkey" FOREIGN KEY ("destVehicleId") REFERENCES "SavingsVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
