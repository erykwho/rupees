-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "AssetThesisStatus" AS ENUM ('BUY_OK', 'HOLD_ONLY', 'EXIT_PLANNED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable AllocationGoal (expand-and-contract safe defaults)
ALTER TABLE "AllocationGoal" ADD COLUMN IF NOT EXISTS "rebalanceAbsBandPp" DECIMAL(5,2) NOT NULL DEFAULT 5;
ALTER TABLE "AllocationGoal" ADD COLUMN IF NOT EXISTS "rebalanceRelBandPct" DECIMAL(5,2) NOT NULL DEFAULT 25;

-- AlterTable Asset (expand-and-contract safe defaults & nullable fields)
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "thesisStatus" "AssetThesisStatus" NOT NULL DEFAULT 'BUY_OK';
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "thesisSummary" VARCHAR(600);
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "lastReviewedAt" TIMESTAMP(3);
