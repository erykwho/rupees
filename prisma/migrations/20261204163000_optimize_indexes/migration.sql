-- Add composite indexes for entity-scoped audit lookup and goal-scoped savings movements
CREATE INDEX IF NOT EXISTS "AuditEvent_userId_entityId_createdAt_idx" ON "AuditEvent"("userId", "entityId", "createdAt");
CREATE INDEX IF NOT EXISTS "SavingsMovement_userId_goalId_date_idx" ON "SavingsMovement"("userId", "goalId", "date");

-- Drop redundant/duplicate indexes covered by composite/unique indexes
DROP INDEX IF EXISTS "SavingsVehicle_userId_isArchived_idx";
DROP INDEX IF EXISTS "MonthlyBudget_userId_year_month_idx";
