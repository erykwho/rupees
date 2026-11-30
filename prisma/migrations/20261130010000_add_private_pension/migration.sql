-- AlterEnum
ALTER TYPE "AuditEntityType" ADD VALUE IF NOT EXISTS 'PENSION_PLAN';
ALTER TYPE "AuditEntityType" ADD VALUE IF NOT EXISTS 'PENSION_MOVEMENT';

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionPlanType" AS ENUM ('PGBL', 'VGBL');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionTaxRegime" AS ENUM ('REGRESSIVE', 'PROGRESSIVE');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionPriceMode" AS ENUM ('AUTO_CVM', 'MANUAL');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionRecurrenceMode" AS ENUM ('AUTO_POST', 'MANUAL_CONFIRM');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionMovementType" AS ENUM (
        'EMPLOYEE_CONTRIBUTION',
        'EMPLOYER_CONTRIBUTION',
        'INITIAL_BALANCE',
        'REDEMPTION',
        'PORTABILITY_IN',
        'PORTABILITY_OUT',
        'RECONCILIATION'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "PensionSharesSource" AS ENUM ('AUTO_CVM', 'USER_EXACT', 'MANUAL_BALANCE');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pensionAnnualTaxableIncomeBRL" DECIMAL(18,2);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PensionPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "institution" TEXT,
    "planType" "PensionPlanType" NOT NULL DEFAULT 'PGBL',
    "taxRegime" "PensionTaxRegime" NOT NULL DEFAULT 'REGRESSIVE',
    "isCorporate" BOOLEAN NOT NULL DEFAULT true,
    "employerName" TEXT,
    "vestingPct" DECIMAL(5,2),
    "fundCnpj" TEXT,
    "fundSubClassId" TEXT NOT NULL DEFAULT '',
    "fundName" TEXT,
    "priceMode" "PensionPriceMode" NOT NULL DEFAULT 'AUTO_CVM',
    "manualQuotaPrice" DECIMAL(18,8),
    "autoContributionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "recurrenceMode" "PensionRecurrenceMode" NOT NULL DEFAULT 'AUTO_POST',
    "autoContributionDay" INTEGER,
    "autoEmployeeAmountBRL" DECIMAL(18,2),
    "autoEmployerAmountBRL" DECIMAL(18,2),
    "autoContributionStartDate" TIMESTAMP(3),
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PensionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PensionMovement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "taxDate" TIMESTAMP(3),
    "type" "PensionMovementType" NOT NULL,
    "amountBRL" DECIMAL(18,2) NOT NULL,
    "employeeCostBRL" DECIMAL(18,2),
    "employerCostBRL" DECIMAL(18,2),
    "shares" DECIMAL(20,8),
    "quotaPrice" DECIMAL(18,8),
    "sharesSource" "PensionSharesSource" NOT NULL DEFAULT 'AUTO_CVM',
    "recurringPeriodKey" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PensionMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FundQuotaCache" (
    "cnpj" TEXT NOT NULL,
    "subClassId" TEXT NOT NULL DEFAULT '',
    "date" TEXT NOT NULL,
    "quotaValue" DECIMAL(18,8) NOT NULL,
    "netWorth" DECIMAL(20,2),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundQuotaCache_pkey" PRIMARY KEY ("cnpj","subClassId","date")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FundQuotaSync" (
    "cnpj" TEXT NOT NULL,
    "subClassId" TEXT NOT NULL DEFAULT '',
    "fundName" TEXT,
    "latestDate" TEXT,
    "latestQuota" DECIMAL(18,8),
    "coveredFrom" TEXT NOT NULL,
    "coveredTo" TEXT NOT NULL,
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundQuotaSync_pkey" PRIMARY KEY ("cnpj","subClassId")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PensionPlan_userId_name_key" ON "PensionPlan"("userId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PensionPlan_userId_isArchived_idx" ON "PensionPlan"("userId", "isArchived");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PensionPlan_fundCnpj_idx" ON "PensionPlan"("fundCnpj");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PensionMovement_planId_type_recurringPeriodKey_key" ON "PensionMovement"("planId", "type", "recurringPeriodKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PensionMovement_userId_date_idx" ON "PensionMovement"("userId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PensionMovement_planId_date_idx" ON "PensionMovement"("planId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FundQuotaCache_cnpj_date_idx" ON "FundQuotaCache"("cnpj", "date");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "PensionPlan" ADD CONSTRAINT "PensionPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "PensionMovement" ADD CONSTRAINT "PensionMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "PensionMovement" ADD CONSTRAINT "PensionMovement_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PensionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
