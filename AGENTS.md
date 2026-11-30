# Rupees — Project Context, Invariants & Agent Instructions

Mobile-first personal investment tracker (**PWA**) for Brazilian equities & FIIs (B3), US stocks & REITs, Fixed Income, and Emergency Reserve — migrated from the **Rupees** Google Sheet and running in production with real financial data.

## Mandatory Language Rule

- **All documentation, commit messages, Pull Request titles/descriptions, and code comments MUST be written in English** — including `AGENTS.md`, `README.md`, `docs/*`, scripts/technical notes, commit messages, and PRs — regardless of the language used in the conversation with the user.
- **User-facing UI copy** remains in **Brazilian Portuguese (`pt-BR`)** for now (including page labels, validation/error messages shown to the user, and Error Boundaries).
- In conversation, reply in the language the user is speaking.

## Living Documentation Rule (Mandatory)

`AGENTS.md` is a **living specification** of Rupees' production invariants and business rules, and `/sobre` (`src/lib/domain/about-content.ts` + `src/components/about-view.tsx`) is its **user-facing living guide** (in `pt-BR`).
- Whenever a change introduces or modifies a **business rule**, **production invariant**, **Prisma schema model/migration rule**, **`localStorage` key/format**, or **API contract**, the agent MUST update the relevant section of `AGENTS.md` in the **same Pull Request**.
- Whenever a change adds, removes, or alters a **user-facing feature**, **pillar capability**, **primary navigation route** (`src/lib/navigation.ts`), **allocation/rebalancing/contribution formula**, **widget/theme catalog**, or **cross-cutting capability** (quotes, projections, events, privacy, security), the agent MUST update `/sobre` (`src/lib/domain/about-content.ts` and, if needed, `src/components/about-view.tsx`) in the **same Pull Request**. Keep examples driven by the real domain functions (`computeDerivedClassTargets`, `computePortfolioSummary`, `computeContributionPlan`) and dynamic counts derived from production registries (`THEMES`, `DASHBOARD_WIDGET_METADATA`, `US_MIN_INVEST_USD`) — enforced automatically by `src/lib/domain/about-content.test.ts`.
- Keep this file concise, declarative, and focused on current truth (not a verbose changelog). If it grows beyond ~250 lines, extract detailed domain specs into `docs/invariants.md` and link them here.
- Every critical invariant documented here should also be backed by an automated check (Vitest unit/API test, Prisma validation, ESLint, Playwright E2E, or GitHub Actions CI) whenever feasible.

## Production Invariants (Never Break)

1. **Strict Multi-Tenant Isolation & Zero IDOR:**
   - Every authenticated API route (`/api/assets/**`, `/api/transactions/**`, `/api/goals`, `/api/sector-goals/**`, `/api/portfolio`, `/api/evolution`, `/api/fixed-income`, `/api/dividends`, `/api/contribution-plan`, `/api/rebalance-tax-aware`, `/api/events/**`, `/api/tickers/**`, `/api/savings/**`, `/api/monthly-budget/**`, `/api/preferences/**`, `/api/security/**`) MUST validate the session (`requireUser()` or `requireAuthenticatedUserAllowLocked()` exclusively on unlock/status endpoints), return `401` when unauthenticated, validate inputs with Zod (`400`), and scope **every** read, update, delete, and cross-entity reference (e.g., `assetId` in `POST`/`PATCH /api/transactions`, `goalId`/`vehicleId` in `/api/savings/movements`, `savingsGoalId` in `/api/monthly-budget/**`) by `userId`.
   - Only `/api/auth/**`, `/api/health`, `/login`, `/manifest.webmanifest`, `/icons/*`, and `/favicon.ico` are accessible without a valid Google session.
2. **Fail-Closed App Lock (`src/proxy.ts` + `src/lib/auth.ts`):**
   - When `appLockEnabled === true`, every page route redirects to `/unlock` and every protected API route returns `423` (`code: "APP_LOCKED"`) without a valid server-signed unlock cookie (`rupees_app_unlock`).
   - Only `/api/security/status`, `/api/security/unlock/pin`, and `/api/security/webauthn/auth/*` may use `requireAuthenticatedUserAllowLocked()`. Changing the PIN, updating timeout settings, or managing WebAuthn devices requires `requireUser()` (app unlocked).
   - Failed PIN attempts MUST enforce progressive rate-limiting/lockout (`429`).
3. **Zero-Downtime Database Migrations (Expand-and-Contract):**
   - Production database updates run exclusively via **Prisma Migrations** (`prisma migrate deploy` in `scripts/vercel-db-sync.mjs`, with one-time `P3005` baseline transition to `00000000000000_init`). **Never** re-enable `prisma db push` in production.
   - Never drop or rename an existing column, table, or enum value in a single deploy. Always use *expand-and-contract* (add nullable/default column first → deploy compatible app code → backfill/migrate → remove legacy column in a subsequent release) so 1-click Vercel rollbacks remain safe.
4. **Three-Pillar Separation, Financial Integrity & Currencies:**
   - Rupees organizes personal finances into **three strictly separated pillars** that MUST NEVER be mixed into a single consolidated total: **Today** (`/mes`, monthly cash flow), **Tomorrow** (`/caixinhas`, short/medium-term savings buckets + Emergency Reserve), and **Long-Term** (`/carteira`, `/evolucao`, `/proventos`, `/lancamentos`, `/aporte`, `/objetivos` labeled *Alocação*).
   - `SavingsGoal` (Caixinhas) is the official home for the Emergency Reserve alongside short/medium-term buckets; legacy `AssetClass.EMERGENCY_RESERVE` in the Long-Term portfolio remains 100% decoupled for backward compatibility and MUST NEVER be included in total invested capital when computing `% Current`, `% Target`, or class rebalancing.
   - B3, Fixed Income, Reserve, Savings Buckets, and Monthly Cash Flow items are recorded in `BRL`; US assets (`US_STOCK`, `US_REIT`) are recorded in `USD` (average price in `USD`) and consolidated into `BRL` using the `USDBRL=X` exchange rate.
   - Fixed Income and legacy Reserve operate with `priceMode = MANUAL` and `manualPrice = 1`; yield updates use `TransactionType.BALANCE_ADJUSTMENT` (which preserves positive/negative signs and forces `unitPrice = 1`).
5. **Transactional Audit Trail (`AuditEvent`):**
   - Every mutation on `ASSET`, `TRANSACTION`, `GOAL`, `SECTOR_GOAL`, `SAVINGS_GOAL`, and `SAVINGS_MOVEMENT` (create, update, delete, revert — including atomic paired transfers) MUST atomically record its corresponding `AuditEvent` inside the same `prisma.$transaction`.
   - Monthly Budget (`/mes`), Security settings, UI/goal preferences (`/api/preferences/**`), and display-order-only reordering (`PUT /api/savings/goals/reorder`, modifying `sortOrder` only) mutations intentionally do NOT record `AuditEvent` rows to keep `/eventos` noise-free; `/eventos` supports pillar filtering (`ALL` | `LONG_TERM` | `SAVINGS`).
6. **Backward-Compatible Client Storage:**
   - `localStorage` readers (theme and privacy mode) MUST gracefully handle missing, corrupted, or legacy shapes with safe defaults — never throw on parse or when `window` is undefined.
7. **React 19 & Next.js 16 Guardrails:**
   - Use `src/proxy.ts` (Next.js 16 convention instead of `middleware.ts`).
   - Keep `experimental.turbopackFileSystemCacheForBuild: false` in `next.config.ts` (and `@tailwindcss/turbopack` >= `4.3.5`) to prevent Vercel warm-cache deploys from emitting stale `globals.css` chunks (`vercel/next.js#100326`).
   - Do not call `setState` synchronously inside a `useEffect` body; use `useSyncExternalStore`, `queueMicrotask`, or async callbacks.
   - Keep friendly `pt-BR` Error Boundaries (`src/app/error.tsx` and `src/app/global-error.tsx`) and `/api/health` (`Cache-Control: no-store`, with optional `?db=1` Neon connectivity check).
8. **Per-User Caching & Read-Your-Own-Writes Consistency (`src/lib/server-cache.ts`, `next.config.ts`):**
   - Server-side financial snapshots (`loadCachedUserPortfolio`, `loadCachedUserEvolutionPageData`, `loadCachedUserDividends`, `loadCachedUserDividendsHomeSummary`, `loadCachedUserAssetDividendMetrics`, `loadCachedUserSavingsSummary`, `loadCachedUserMonthlyBudgetHomeSummary`) MUST scope cache keys and tags strictly by `userId` (`portfolio:<userId>`, `evolution:<userId>`, `fixed-income:<userId>`, `dividends:<userId>`, `savings:<userId>`, `monthly-budget:<userId>`, 60s TTL) and NEVER leak data across tenants.
   - Whenever a change adds required fields to or alters the serialized shape of any `runCachedForUser` snapshot, the agent MUST increment its `keyPrefix` version (e.g., `user-portfolio-v2`, `user-savings-v1`) so Vercel's persistent Data Cache (SWR) never serves an older pre-deploy shape to newly deployed components, and consumers MUST guard newly added fields defensively.
   - Every mutation Route Handler MUST immediately expire its affected tags (`invalidateUserFinancialCaches`, `invalidateUserSavingsCaches`, or `invalidateUserMonthlyBudgetCaches` using `revalidateTag(tag, { expire: 0 })`, or `revalidatePath` for user preference writes), and mutating client components MUST call `router.refresh()` to clear the 30s dynamic Client Router Cache (`experimental.staleTimes.dynamic: 30`, strictly shorter than the 5-minute minimum App Lock timeout).

## Core Domain Business Rules

1. **Allocation Goal Hierarchy & Tolerance Bands (`AllocationGoal`, `src/lib/domain/tolerance-bands.ts`, `/api/goals`, UI label `Alocação` at `/objetivos`):**
   - `Fixed Income` + `Variable Income` = 100%; within Variable Income: `Brazil` + `USA` = 100%; within Brazil: `Stocks` + `FIIs` = 100%; within USA: `Stocks` + `REITs` = 100%.
   - Each asset's portfolio target `%` = `Class Target % * targetPctInClass`. Active assets within each investment class should sum to 100% (zero-quantity active assets are allowed).
   - Configurable **5/25 Tolerance Bands** (`rebalanceAbsBandPp` default `5` pp in `[0.5, 25]`, `rebalanceRelBandPct` default `25%` in `[5, 100]`, audited on `GOAL`): each class/hierarchy node uses `tolerancePp = min(absBandPp, (relBandPct / 100) * targetPct)` to classify `OK`, `UNDER_BAND`, or `OVER_BAND` (with `0.05 pp` boundary tolerance; `0%` target with positive actual weight marks `OVER_BAND`).
2. **Sector Goals (`SectorGoal`, `/api/sector-goals`):**
   - Apply exclusively to Variable Income classes (`BR_STOCK`, `BR_FII`, `US_STOCK`, `US_REIT`).
   - Renaming a sector propagates the new name to the user's linked assets in the same transaction; deleting a sector with linked assets MUST be blocked with `409`, listing affected tickers.
   - When a Variable Income class has `SectorGoal` rows configured, `computeContributionPlan` and `computeNextRebalanceAssets` respect sector targets (`respectSectorGoals = true` default) using full real sector exposure (including quarantined/ignored assets).
3. **Contribution Planner, Thesis Lock & Tax-Aware Rebalancing (`src/lib/domain/rebalancing.ts`, `asset-thesis.ts`, `tax-aware-rebalancing.ts`, `/api/contribution-plan`, `/api/rebalance-tax-aware`, `/aporte?valor=X&modo=tax-aware`):**
   - **3-Stage Sector-Aware Hierarchical Water-Filling** (`computeContributionPlan`): Stage 1 allocates across eligible classes capped at `maxAssets` with infeasibility pruning; Stage 1.5 allocates across configured Variable Income sectors (when `respectSectorGoals = true` and `cls.hasSectorGoals = true`) using real sector exposure; Stage 2 allocates intra-sector/intra-class slots by marginal error reduction and asset water-filling.
   - Supports `"RELATIVE"` (default chi-squared proportional water-filling) and `"ABSOLUTE"` (L2 BRL-deficit water-filling with proportional surplus), `ignoredClasses`, `ignoredTickers`, `maxAssets`, and falls back gracefully when all eligible classes are above target. Returns Before→After class/sector drift diagnostics (`classImpacts` with tolerance band transitions, `sectorImpacts`, `sectorWarnings`, `thesisBlockedTickers`, `totalDriftBeforePp`, `totalDriftAfterPp`).
   - Discretization & remainder sweep: B3 (`BR_STOCK`, `BR_FII`) uses integer share quantities only with error-reducing rounding; USA (`US_STOCK`, `US_REIT`) allows fractional shares with a minimum US\$ 5 contribution converted to BRL (`US_MIN_INVEST_USD`); Fixed Income allows >= R\$ 1; leftover cash sweeps via water-filling into funded fractional assets (or optimal B3 shares when B3-only).
   - **Asset Thesis Lock & Periodic Review (`Asset.thesisStatus`, `thesisSummary`, `lastReviewedAt`):** `BUY_OK` (default), `HOLD_ONLY` (quarantine: keeps real weight in class/sector exposure without breaking class target sums, automatically excluded from buy suggestions and `computeNextRebalanceAssets`), and `EXIT_PLANNED` (excluded from buys and prioritized first in Tax-Aware sells). Variable Income active positions surface `DRAWDOWN_ALERT` (`<= -25%` below avg cost unless reviewed within 90 days) or `REVIEW_DUE` (`> 365` days since last review), with 1-click review/status mutations audited on `ASSET`.
   - **Opt-In Tax-Aware Rebalancing (`computeTaxAwareRebalancePlan`, `/api/rebalance-tax-aware`):** Triggered explicitly via the `Aporte + Vendas (IR)` mode on `/aporte`. Computes class sell excess after new-cash dilution toward `"BAND_EDGE"` (default, upper band $U_c$) or `"EXACT_TARGET"` ($T_c$), prioritizes `EXIT_PLANNED`/inactive holdings, models the Brazilian R\$ 20,000/month `BR_STOCK` gross-sales exemption cliff using current-month `SELL` transactions (`PortfolioTaxContext`, built in `portfolio-loader.ts` with zero extra queries), prioritizes tax-loss harvesting (`estimatedTaxBRL = 0`) and lowest effective tax drag (`BR_FII` 20%, `US_STOCK`/`US_REIT` 15% annual under Law 14.754/2023, `FIXED_INCOME` excluded by default or `taxExempt`/regressive IR), supports strict `zeroTaxOnly` mode, prevents sell+buy round-trips, and feeds net proceeds + new cash into `computeContributionPlan` on a post-sell virtual portfolio.
4. **Ticker Validation & Market Quotes (`src/lib/quotes.ts`, `src/lib/ticker-validator.ts`, `src/lib/fixed-income-rates.ts`):**
   - Quotes via `yahoo-finance2` covering B3 (`.SA` suffix), US tickers, and `USDBRL=X`, with a 15-minute `QuoteCache` and fallback to the last valid quote.
   - Normal page navigation uses **Stale-While-Revalidate (SWR)** via Next.js `after()` (`src/lib/background-work.ts`) for expired `QuoteCache` entries, `PENDING`/`INVALID` rechecks, BCB SGS benchmarks/history, and incremental Yahoo historical charts (with a 6-hour sync cooldown on `HistoricalQuoteSync.updatedAt`); only cold misses (no cached row) or explicit `?refresh=1` / `?refresh=true` requests fetch synchronously.
   - Variable Income assets are validated on Yahoo when creating or changing ticker/class (`422 INVALID_TICKER` when invalid; `503 YAHOO_UNAVAILABLE` when unavailable, unless `allowUnverifiedOnUnavailable: true` is passed to save as `PENDING`).
5. **Portfolio Evolution, Fixed Income & Long-Term Projections (`src/lib/domain/evolution.ts`, `fixed-income.ts`, `long-term-projection.ts`):**
   - Historical series reconstructs equity value, invested capital, nominal gain, and weighted return backed by `HistoricalQuoteCache` / `HistoricalQuoteSync`.
   - Fixed Income projection computes projected yields using benchmarks (CDI, Selic, IPCA, Prefixed) and tax rules (`taxExempt` vs progressive IR).
   - Long-term projection models monthly contributions, real/nominal returns, and inflation.
6. **Automatic Dividends & Passive Income (`src/lib/domain/dividends.ts`, `dividend-projection.ts`, `src/lib/dividends-providers.ts`, `dividends-sync.ts`, `dividends-loader.ts`, `/proventos`, `/api/dividends`, `/api/preferences/dividend-goal`):**
   - Fully automatic and scoped exclusively to Variable Income (`BR_STOCK`, `BR_FII`, `US_STOCK`, `US_REIT`); Fixed Income and Emergency Reserve remain strictly excluded.
   - Layered free market providers cached in shared Postgres tables (`DividendEventCache`, `DividendSync`, 12-hour SWR cooldown): public B3 endpoints (`fundsProxy/GetListedSupplementFunds` for `BR_FII`, `listedCompaniesProxy/GetListedSupplementCompany` + paginated `GetListedCashDividends` for `BR_STOCK`, strictly filtering by ISIN share class `ACNOR`/`ACNPR`/`CTF`/`CDA` to exclude subscription receipts and non-cash actions) + `yahoo-finance2` (`chart(..., { events: "div,split" })`) for US assets, historical FII backfill beyond B3's ~12M window, and automatic BR fallback.
   - Eligibility replays `BUY`/`SELL` transactions inclusively on `dataCom` (`txDate <= dataCom`) when provided by B3, or strictly prior to `exDate` (`txDate < exDate`) for Yahoo-only events. Cash history groups by `effectiveDate = paymentDate ?? exDate`; closed/sold positions contribute to historical totals while contributing R\$ 0 to current run-rate estimates.
   - Net-of-tax defaults apply 15% withholding on BR `JCP` and 30% on US dividends (0% on BR dividends and FII yields), with instant client-side Net/Gross toggle; USD dividends convert via historical `USDBRL=X` (`HistoricalQuoteCache`) for past payments and current `USDBRL=X` for run-rate/future estimates.
   - Optional persisted monthly passive income goal (`User.dividendMonthlyGoalBRL`, `/api/preferences/dividend-goal`) feeds the `/proventos` progress bar, passive-income snowball simulator, and optional Home widget; `/carteira` displays non-blocking `DY 12M` / `YoC` / `Proventos 12M` metrics hydrated from the same cache without delaying SSR.
7. **Tomorrow — Savings Buckets & Emergency Reserve (`src/lib/domain/savings.ts`, `/caixinhas`, `/api/savings/**`):**
   - `SavingsGoal` supports optional `targetAmount` and `targetDate` (open-ended sinking funds allowed), `isEmergencyReserve`, archival (`isClosed`), and press-and-hold drag reordering (`PUT /api/savings/goals/reorder`). Active goals are ordered primarily by `sortOrder` (with `isEmergencyReserve` only as a tie-breaker so the Emergency Reserve can be freely positioned); newly created goals default to `maxSortOrder + 1`. Deleting a goal or custody vehicle (`SavingsVehicle`) with linked movements MUST be blocked with `409`.
   - `SavingsMovement` supports `DEPOSIT`, `WITHDRAWAL`, `YIELD_ADJUSTMENT`, and atomic paired `TRANSFER` (`TRANSFER_OUT` + `TRANSFER_IN` sharing `transferGroupId` and audited as a single `SAVINGS_MOVEMENT` event).
   - Custody matrix reconciles balances across `SavingsGoal × SavingsVehicle`. `EmergencyReserveConfig` evaluates scenarios (`MONTHS` of monthly expense or `FIXED` BRL) using `MAX(scenarios)` with 1-click apply to the Emergency Reserve goal.
8. **Today — Monthly Cash Flow (`src/lib/domain/monthly-budget.ts`, `/mes`, `/api/monthly-budget/**`):**
   - Tracks per-month `checkingBalance`, `reportDate`, `MonthlyIncome` (`isReceived`), `MonthlyExpense` (categories `BILL`/`VARIABLE`/`INVESTMENT`/`TAX`, `isUnexpected`, `isPaid`), and `MonthlyAllocation` (`LONG_TERM_DEPOSIT`, `SAVINGS_DEPOSIT`, `SAVINGS_WITHDRAWAL`, `isExecuted`).
   - Core cash-flow invariants: `netIncome = totalIncome - taxExpenses`; `realAvailableCash = checkingBalance + pendingIncome + pendingSavingsWithdrawals`; `surplusBeforeInvestments = realAvailableCash - pendingExpenses`; `finalSurplus = surplusBeforeInvestments - pendingInvestments`.
   - Each section (`INCOMES`, `REGULAR_EXPENSES`, `UNEXPECTED_EXPENSES`, `DEPOSIT_ALLOCATIONS`, `WITHDRAWAL_ALLOCATIONS`) supports press-and-hold drag reordering persisted via `PUT /api/monthly-budget/[id]/reorder` (with contiguous `sortOrder` across split expense/allocation partitions); new items default to `maxSortOrder + 1`, and custom ordering is preserved when cloning recurring items into a new month.
   - New months clone recurring incomes, recurring non-unexpected expenses, and recurring allocations (skipping closed `SavingsGoal`s), resetting all statuses and `linkedMovementId`.
   - Assisted 1-click bridge (`POST /api/monthly-budget/allocations/[itemId]/execute-to-savings`) atomically records the `SavingsMovement` + `AuditEvent` and marks the monthly item executed (`linkedMovementId`, preventing double execution with `409`).
   - Completing or uncompleting monthly items (`PATCH /api/monthly-budget/{incomes,expenses,allocations}/[itemId]` and `POST /api/monthly-budget/allocations/[itemId]/execute-to-savings`) accepts an optional `adjustCheckingBalance: boolean` flag that atomically updates `MonthlyBudget.checkingBalance` and `reportDate` inside `prisma.$transaction` only on an actual status transition (`computeCheckingBalanceDelta`: `+amount` for `INCOME`/`SAVINGS_WITHDRAWAL`, `-amount` for `EXPENSE`/`LONG_TERM_DEPOSIT`/`SAVINGS_DEPOSIT`; inverse when unmarking), after explicit user confirmation in the UI modal.
9. **Customizable Overview, Appearance Themes & Settings (`src/lib/domain/dashboard-config.ts`, `src/lib/themes.ts`, `/`, `/configuracoes`, `/api/preferences/dashboard`):**
   - Per-user overview layout (`User.dashboardConfigJson`, versioned JSON) controls the optional header `+ Lançamento` button, active state, free ordering, and per-widget options across 8 modular widgets spanning the 3 pillars (`monthly_summary`, `monthly_pending`, `savings_summary`, `savings_goals`, `portfolio_summary`, `rebalance_next`, `allocation_overview`, `dividends_summary`), while keeping pillar totals strictly separated.
   - `normalizeDashboardConfig` is forward- and backward-compatible (falls back to the 4-widget default preset on missing/corrupted JSON, drops unknown/duplicate widget IDs, and appends newly introduced catalog widgets disabled).
   - `src/app/(dashboard)/page.tsx` uses `getRequiredPillars(config)` to load only pillars that have at least one enabled widget (loading dividends exclusively when `dividends_summary` is enabled).
   - Five device-local appearance themes (`localStorage` key `rupees-theme`, falling back to OS `prefers-color-scheme` when unset or invalid): `light` (*Claro*), `paper` (*Papel & Areia*), `dark` (*Café & Pedra*, preserving legacy `"dark"` ID), `dracula` (*Dracula*), and `nord` (*Nord*). `<html>` sets `data-theme="<id>"` on every theme and `.dark` on dark-mode themes (`dark`, `dracula`, `nord`), with zero-FOUC initialization via `buildThemeInitScript()` in `src/app/layout.tsx`. Primary UI chrome uses the semantic `brand-*` scale (`--color-brand-50..950`, e.g., Dracula purple `#bd93f9` / Nord frost `#88c0d0`), while `emerald-*` is reserved for positive financial values and the Long-Term pillar; Recharts charts, `getAssetClassColor`, and PWA `meta[name="theme-color"]` read directly from `src/lib/themes.ts`.
10. **Security, App Lock & Privacy Mode (`src/lib/domain/security.ts`, `src/lib/app-lock.ts`, `src/lib/privacy.ts`):**
    - Authentication via Auth.js v5 (`next-auth@beta`, JWT) with Google OAuth 2.0 + `ALLOWED_EMAILS` allowlist.
    - Optional App Lock with 6-digit PIN (salted scrypt hash) and WebAuthn biometrics (`@simplewebauthn/server`), sliding inactivity window, and temporary lockout after consecutive failures.
11. **About & Living Methodology Guide (`src/lib/domain/about-content.ts`, `src/lib/navigation.ts`, `/sobre`):**
    - Authenticated page (under the *Sistema* sidebar group and linked from `/configuracoes`) presenting Rupees' three separated pillars, Long-Term fundamentals, worked rebalancing calculations (including 3-stage sector awareness, 5/25 tolerance bands, Tax-Aware rebalancing, and Thesis Lock), an interactive illustrative mini-simulator powered by the real `computeDerivedClassTargets` / `computePortfolioSummary` / `computeContributionPlan` / `computePortfolioToleranceBands` engines (never exposing or mutating user data, and unaffected by Privacy Mode), and cross-cutting features.
    - Drift protection: `src/lib/domain/about-content.test.ts` verifies that every primary route in `src/lib/navigation.ts` (except `/sobre`) is documented, every `INVESTMENT_CLASSES` entry is represented, dynamic counts read directly from `THEMES` / `DASHBOARD_WIDGET_METADATA` / `US_MIN_INVEST_USD`, and all worked examples match the real calculation engine.

## Stack & Infrastructure

- **Framework:** Next.js 16 (App Router, TypeScript, Turbopack), React 19, Tailwind CSS v4, Recharts, Lucide icons, Zod, `@dnd-kit`.
- **Package Manager:** `pnpm` (v12, with `pnpm-workspace.yaml` enabling `allowBuilds` for Prisma/esbuild).
- **Database:** Neon PostgreSQL + Prisma v6 (`prisma/schema.prisma`, versioned `prisma/migrations/`, synced automatically via `prisma migrate deploy` in `scripts/vercel-db-sync.mjs` when `VERCEL_ENV=production`).
- **CI/CD & Hosting:** GitHub Actions (`.github/workflows/ci.yml` running `prisma validate`, `pnpm test`, `pnpm lint`, `pnpm build`, and `pnpm test:e2e`) + Vercel (`https://rupees-two.vercel.app`, continuous deployment from `master`).

## Directory Structure

- `.github/workflows/ci.yml` — GitHub Actions CI pipeline (Prisma validate, Vitest, ESLint, Next.js build, and Playwright E2E).
- `e2e/smoke.spec.ts` & `playwright.config.ts` — Mobile PWA Playwright E2E smoke tests (`/api/health`, `/login` redirects, fail-closed `401` APIs, theme persistence, and PWA manifest).
- `prisma/schema.prisma` & `prisma/migrations/` — Data models (`User`, `AllocationGoal`, `SectorGoal`, `Asset`, `Transaction`, `QuoteCache`, `HistoricalQuoteCache`, `HistoricalQuoteSync`, `DividendEventCache`, `DividendSync`, `AuditEvent`, `WebAuthnCredential`, `SecurityChallenge`, `SavingsGoal`, `SavingsVehicle`, `SavingsMovement`, `EmergencyReserveConfig`, `MonthlyBudget`, `MonthlyIncome`, `MonthlyExpense`, `MonthlyAllocation`) and versioned SQL migrations.
- `prisma/import-sheets.ts`, `import-financial-sheet.ts`, `fix-event-dates.ts`, `cleanup-mar2025-reversals.ts` — Idempotent import and data maintenance scripts.
- `scripts/vercel-db-sync.mjs` — Production-only `prisma migrate deploy` runner (with one-time `P3005` baseline and no `db push` fallback).
- `src/lib/domain/` — Pure domain engines and Vitest suites (`calculations`, `rebalancing`, `tolerance-bands`, `tax-aware-rebalancing`, `asset-thesis`, `evolution`, `fixed-income`, `long-term-projection`, `dividends`, `dividend-projection`, `savings`, `monthly-budget`, `reorder`, `dashboard-config`, `about-content`, `financial-sheet-import`, `audit`, `security`, `ticker-validation`, `chart-zoom`, `chart-interaction`, `event-date-sync`, `reversal-cleanup`, `types`).
- `src/lib/` — Loaders and services (`portfolio-loader`, `evolution-loader`, `fixed-income-loader`, `dividends-loader`, `dividends-providers`, `dividends-sync`, `savings-loader`, `monthly-budget-loader`, `quotes`, `historical-quotes`, `fixed-income-rates`, `server-cache`, `background-work`, `audit-service`, `app-lock`, `app-lock-token`, `webauthn`, `privacy`, `themes`, `navigation`, `pull-to-refresh`, `error-recovery`, `auth`, `prisma`).
- `src/app/(dashboard)/` — Authenticated pages + `loading.tsx` skeletons: `/` (Customizable 3-Pillar Overview), `/mes` (Monthly Cash Flow), `/caixinhas` (Savings Buckets), `/carteira` (Portfolio), `/evolucao` (Evolution), `/proventos` (Dividends & Passive Income), `/lancamentos` (Transactions), `/aporte` (Contribution Planner), `/objetivos` (Allocation Goals), `/eventos` (Audit Events), `/configuracoes` (Settings & Overview Customization), `/seguranca` (Security), `/sobre` (About & Living Methodology Guide).
- `src/app/api/` — Protected REST routes + `/api/health` + security/contract Vitest suites (`routes.test.ts`, `route.test.ts`).
- `src/app/error.tsx` & `src/app/global-error.tsx` — `pt-BR` Error Boundaries.

## Commands & Conventions

- `pnpm test` — Run unit and API security/contract tests (Vitest). Always add or update tests when changing `src/lib/domain/` or `src/app/api/`.
- `pnpm test:e2e` — Run mobile PWA E2E smoke tests (Playwright) against the production Next.js server (`pnpm build` first).
- `pnpm lint` — Run ESLint checks.
- `pnpm build` — Run `prisma generate && node scripts/vercel-db-sync.mjs && next build`.
- `pnpm db:migrate` — Create and apply a new Prisma migration locally (`prisma migrate dev`). Always commit generated files under `prisma/migrations/`.
- `pnpm db:migrate:deploy` — Apply pending migrations in staging/production environments.
- `pnpm db:import:sheet` — Idempotent script (`prisma/import-financial-sheet.ts`) with `--dry-run` default and `--apply` for importing `Investimentos - Geral` and monthly tabs from CSV.
- `pnpm db:fix-event-dates` — Idempotent script (`prisma/fix-event-dates.ts`) with `--dry-run` default and `--apply`, accepting `--csv` (Aportes tab) and/or `--bootstrap` (initial `GOAL` and `ASSET` events).
- **Pre-PR Verification:** Always validate `prisma validate`, `pnpm test`, `pnpm lint`, `pnpm build`, and `pnpm test:e2e` before opening a PR.
- **Neon PostgreSQL Direct Operations:**
  - When a task requires direct inspection or maintenance on the production database and `DATABASE_URL` is not configured in the environment, request a **Neon API Key** (preferably **Project-scoped** for project `snowy-sound-74057301`) or a temporary `DATABASE_URL` from the user.
  - **Always provide the direct Neon Console link to generate the key:**
    - Project-scoped key (**recommended**, Editor permissions restricted to a single project): open [Neon Console](https://console.neon.tech) → select the organization → **Settings > API keys > Create new > Project-scoped** (project `snowy-sound-74057301`).
    - Direct shortcut for personal keys: `https://console.neon.tech/app/settings/api-keys` (**Account settings > API keys**).
    - Official Neon references: key management (`https://neon.com/docs/manage/api-keys`) and agent setup (`https://neon.com/prompts/agent-setup.md`; note that `neon login` requires interactive browser auth).
  - Neon project: ID `snowy-sound-74057301` (primary branch `production`, database `neondb`, role `neondb_owner`).
  - With the API Key, fetch `connection_uri` via Neon API v2 (`GET https://console.neon.tech/api/v2/projects/snowy-sound-74057301/connection_uri?branch_id=<branch_id>&database_name=neondb&role_name=neondb_owner`, listing branches at `/branches` if needed). Note: project-scoped keys return `404` on `GET /api/v2/projects` — call `/projects/snowy-sound-74057301/...` directly.
  - **Mandatory security & operational rules:**
    - Never print the API Key or `DATABASE_URL` in logs/output or save them to versioned files; pass the URI strictly via in-memory environment variables (and remove any temporary files immediately after use).
    - Always run write scripts in `--dry-run` mode first, present the summary to the user, apply (`--apply`) only after confirmation, and re-verify idempotency afterward.
    - When finished, remind the user to revoke/rotate the temporary Neon API Key and provide the Neon Console link again (`https://console.neon.tech` → organization → **Settings > API keys**, or `https://console.neon.tech/app/settings/api-keys` for personal keys).
- **Git Commit Author (required for Vercel Hobby):** Before creating any commit, ensure:
  - `git config user.name "Eryk Humberto Oliveira Alves"`
  - `git config user.email "erykwho@gmail.com"`
- **Pull Request Workflow:** Always work on a dedicated feature branch and open a Pull Request against `master` via `gh pr create` instead of pushing directly to `master` (validating `prisma validate`, `pnpm test`, `pnpm lint`, `pnpm build`, and `pnpm test:e2e` first). Before pushing new commits to an existing branch in an ongoing conversation, check the PR state (`gh pr view --json state`); if `CLOSED` or `MERGED`, run `git fetch origin`, create a **new branch** from `origin/master`, and open a **new PR**.
- **UI Mobile-First & Vertical Density:** Rupees is used primarily as a mobile PWA (~360–414px width). When building or updating tabs, filter bars, segmented controls, and chart headers:
  - Avoid wrapping tabs, filters, or selectors onto multiple lines (`flex-wrap`) on mobile.
  - Prefer concise labels (e.g., `Projeção RF`, `Patrimônio | Ganho (R$) | Retorno (%)`, `Dia / Mês`), single-row layouts (`grid-cols-3` + `whitespace-nowrap`), and compact mobile controls (single-row bar + bottom sheet for multi-select, native `<select>` for single-select), keeping expanded chips on larger screens (`sm:`/`md:`) where appropriate.
  - Prioritize keeping primary content (KPIs, tables, and charts) comfortably above the fold on mobile.
- **Planned V2 Roadmap:** Annual Brazilian Income Tax report (`Informe` tab from the spreadsheet).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
