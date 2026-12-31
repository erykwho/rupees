-- Expand-and-contract safe nullable columns for per-item notes in Monthly Budget
ALTER TABLE "MonthlyIncome" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "MonthlyExpense" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "MonthlyAllocation" ADD COLUMN IF NOT EXISTS "notes" TEXT;
