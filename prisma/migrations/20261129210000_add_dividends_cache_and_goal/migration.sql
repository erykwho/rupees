-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "DividendEventType" AS ENUM ('DIVIDEND', 'JCP', 'FII_YIELD', 'OTHER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "DividendDataSource" AS ENUM ('B3', 'YAHOO');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dividendMonthlyGoalBRL" DECIMAL(18,2);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DividendEventCache" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "exDate" TEXT NOT NULL,
    "dataCom" TEXT,
    "paymentDate" TEXT,
    "eventType" "DividendEventType" NOT NULL DEFAULT 'DIVIDEND',
    "amountPerShare" DECIMAL(18,8) NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'BRL',
    "source" "DividendDataSource" NOT NULL,
    "relatedTo" TEXT,
    "isSplitAdjusted" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DividendEventCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DividendSync" (
    "symbol" TEXT NOT NULL,
    "primarySource" "DividendDataSource",
    "coveredFrom" TEXT NOT NULL,
    "coveredTo" TEXT NOT NULL,
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DividendSync_pkey" PRIMARY KEY ("symbol")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "DividendEventCache_symbol_source_eventKey_key" ON "DividendEventCache"("symbol", "source", "eventKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DividendEventCache_symbol_paymentDate_idx" ON "DividendEventCache"("symbol", "paymentDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DividendEventCache_symbol_exDate_idx" ON "DividendEventCache"("symbol", "exDate");
