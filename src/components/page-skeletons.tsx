import { cn } from "@/lib/utils";

function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-lg bg-slate-200/75 dark:bg-slate-800/80",
        className
      )}
    />
  );
}

export function DashboardDefaultSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando página..."
      className="space-y-4 sm:space-y-5"
    >
      {/* Compact Adaptive Header */}
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-36 rounded-xl" />
        <div className="flex items-center gap-1.5">
          <SkeletonBlock className="h-8 w-8 rounded-xl" />
          <SkeletonBlock className="h-8 w-8 rounded-xl" />
          <SkeletonBlock className="h-8 w-24 rounded-xl" />
        </div>
      </div>

      {/* Modular 2-Column Widget Grid */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 lg:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SkeletonBlock className="h-7 w-7 rounded-lg" />
                <SkeletonBlock className="h-4 w-32" />
              </div>
              <SkeletonBlock className="h-3.5 w-16" />
            </div>
            <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              {Array.from({ length: 3 }).map((__, j) => (
                <div key={j} className="space-y-1.5">
                  <SkeletonBlock className="h-3 w-16" />
                  <SkeletonBlock className="h-5 w-20" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PortfolioPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando carteira..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-28 rounded-xl" />
        <SkeletonBlock className="h-8 w-28 rounded-xl" />
      </div>

      {/* Compact Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 flex-1 rounded-xl" />
          <SkeletonBlock className="h-9 w-24 rounded-xl" />
        </div>
      </div>

      {/* Asset List Rows */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3.5"
            >
              <div className="space-y-1.5">
                <SkeletonBlock className="h-4 w-20" />
                <SkeletonBlock className="h-3 w-32" />
              </div>
              <div className="flex flex-col items-end space-y-1.5">
                <SkeletonBlock className="h-4 w-24" />
                <SkeletonBlock className="h-3 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EvolutionPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando evolução..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-28 rounded-xl" />
        <SkeletonBlock className="h-8 w-8 rounded-xl" />
      </div>

      {/* Main 3-Tab Switcher */}
      <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-80 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-2 h-6 w-24" />
          </div>
        ))}
      </div>

      {/* Main Chart Card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBlock className="h-4 w-36" />
          <SkeletonBlock className="h-7 w-32 rounded-lg" />
        </div>
        <SkeletonBlock className="mt-4 h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function TransactionsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando lançamentos..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-36 rounded-xl" />
        <SkeletonBlock className="h-8 w-32 rounded-xl" />
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 flex-1 rounded-xl" />
          <SkeletonBlock className="h-9 w-28 rounded-xl" />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3.5"
            >
              <div className="space-y-1.5">
                <SkeletonBlock className="h-4 w-24" />
                <SkeletonBlock className="h-3 w-20" />
              </div>
              <div className="flex flex-col items-end space-y-1.5">
                <SkeletonBlock className="h-4 w-24" />
                <SkeletonBlock className="h-3 w-14" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SavingsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando caixinhas..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-32 rounded-xl" />
        <div className="flex items-center gap-1.5">
          <SkeletonBlock className="h-8 w-24 rounded-xl" />
          <SkeletonBlock className="h-8 w-28 rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900",
              i === 2 && "col-span-2 sm:col-span-1"
            )}
          >
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-2 h-6 w-28" />
          </div>
        ))}
      </div>

      <div className="grid w-full grid-cols-4 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-96 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2">
              <SkeletonBlock className="h-4 w-36" />
              <SkeletonBlock className="h-5 w-24" />
            </div>
            <SkeletonBlock className="mt-3 h-2 w-full rounded-full" />
            <SkeletonBlock className="mt-2.5 h-3 w-44" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MonthlyBudgetPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando controle do mês..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-36 rounded-xl" />
        <SkeletonBlock className="h-8 w-32 rounded-xl" />
      </div>

      <div className="space-y-2.5">
        {Array.from({ length: 2 }).map((_, cardIdx) => (
          <div
            key={cardIdx}
            className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-5 w-24 rounded-lg" />
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <SkeletonBlock className="h-3 w-20" />
                  <SkeletonBlock className="h-5 w-24" />
                  <SkeletonBlock className="h-3 w-28" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-80 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div className="flex items-center gap-2.5">
                <SkeletonBlock className="h-5 w-5 rounded-full" />
                <SkeletonBlock className="h-4 w-32" />
              </div>
              <SkeletonBlock className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SettingsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando configurações..."
      className="mx-auto max-w-3xl space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-7 w-36 rounded-xl" />
          <SkeletonBlock className="h-3.5 w-60" />
        </div>
        <SkeletonBlock className="h-8 w-24 rounded-xl" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <SkeletonBlock className="h-5 w-36" />
          <SkeletonBlock className="h-6 w-20 rounded-lg" />
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 px-4 py-3.5"
            >
              <div className="flex items-center gap-2.5">
                <SkeletonBlock className="h-10 w-6 rounded-md" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-40" />
                  <SkeletonBlock className="h-3 w-52" />
                </div>
              </div>
              <SkeletonBlock className="h-6 w-11 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DividendsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando proventos..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-7 w-32 rounded-xl" />
          <SkeletonBlock className="h-3.5 w-44" />
        </div>
        <div className="flex items-center gap-1.5">
          <SkeletonBlock className="h-8 w-28 rounded-xl" />
          <SkeletonBlock className="h-8 w-8 rounded-xl" />
        </div>
      </div>

      {/* 3-tab bar */}
      <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-80 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-2 h-6 w-24" />
            <SkeletonBlock className="mt-1.5 h-3 w-16" />
          </div>
        ))}
      </div>

      {/* Chart card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBlock className="h-5 w-40" />
          <SkeletonBlock className="h-7 w-36 rounded-lg" />
        </div>
        <SkeletonBlock className="mt-4 h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function PensionPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando previdência privada..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-7 w-36 rounded-xl" />
          <SkeletonBlock className="h-3.5 w-48" />
        </div>
        <div className="flex items-center gap-1.5">
          <SkeletonBlock className="h-8 w-8 rounded-xl" />
          <SkeletonBlock className="h-8 w-28 rounded-xl" />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="mt-2 h-6 w-24" />
            <SkeletonBlock className="mt-1.5 h-3 w-16" />
          </div>
        ))}
      </div>

      {/* 3-tab bar */}
      <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-80 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
        <SkeletonBlock className="h-7 w-full rounded-lg" />
      </div>

      {/* Chart + Fund cards */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBlock className="h-5 w-44" />
          <SkeletonBlock className="h-7 w-32 rounded-lg" />
        </div>
        <SkeletonBlock className="mt-4 h-56 w-full rounded-xl" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-4 w-44" />
            <SkeletonBlock className="mt-2 h-6 w-32" />
            <SkeletonBlock className="mt-3 h-2 w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}



export function ContributionPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando plano de aporte..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-40 rounded-xl" />
        <SkeletonBlock className="h-9 w-44 rounded-xl" />
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-4 w-32" />
        <SkeletonBlock className="mt-2.5 h-11 w-full rounded-xl" />
        <div className="mt-3 flex gap-2">
          <SkeletonBlock className="h-8 w-20 rounded-xl" />
          <SkeletonBlock className="h-8 w-20 rounded-xl" />
          <SkeletonBlock className="h-8 w-20 rounded-xl" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-3 w-16" />
            <SkeletonBlock className="mt-2 h-5 w-24" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between py-3">
            <SkeletonBlock className="h-5 w-32" />
            <SkeletonBlock className="h-5 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function GoalsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando metas de alocação..."
      className="space-y-4 sm:space-y-5"
    >
      <SkeletonBlock className="h-7 w-36 rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-4 w-32" />
            <SkeletonBlock className="mt-3 h-10 w-full rounded-xl" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="mt-3 h-32 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function EventsPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando eventos..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-7 w-32 rounded-xl" />
        <SkeletonBlock className="h-9 w-48 rounded-xl" />
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between border-b border-slate-100 py-3 last:border-b-0 dark:border-slate-800"
          >
            <div className="space-y-1.5">
              <SkeletonBlock className="h-4 w-44" />
              <SkeletonBlock className="h-3 w-28" />
            </div>
            <SkeletonBlock className="h-7 w-20 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SecurityPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando segurança..."
      className="space-y-4 sm:space-y-5"
    >
      <SkeletonBlock className="h-7 w-36 rounded-xl" />
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
        >
          <SkeletonBlock className="h-5 w-40" />
          <SkeletonBlock className="mt-2 h-4 w-64" />
          <SkeletonBlock className="mt-4 h-10 w-36 rounded-xl" />
        </div>
      ))}
    </div>
  );
}

export function AboutPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando guia metodológico..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center gap-3">
        <SkeletonBlock className="h-10 w-10 rounded-xl" />
        <div className="space-y-1.5">
          <SkeletonBlock className="h-6 w-40 rounded-lg" />
          <SkeletonBlock className="h-3.5 w-64" />
        </div>
      </div>
      <SkeletonBlock className="h-10 w-full rounded-xl sm:w-80" />
      <div className="h-32 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
      <div className="h-56 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
    </div>
  );
}
