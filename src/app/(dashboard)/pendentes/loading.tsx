export default function PendentesLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando pendências..."
      className="space-y-4 sm:space-y-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-7 w-36 animate-pulse rounded-xl bg-slate-200/75 dark:bg-slate-800/80" />
        <div className="h-8 w-24 animate-pulse rounded-xl bg-slate-200/75 dark:bg-slate-800/80" />
      </div>
      <div className="h-9 w-full animate-pulse rounded-xl bg-slate-200/75 sm:w-80 dark:bg-slate-800/80" />
      <div className="space-y-2.5">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-2">
                <div className="h-4 w-32 animate-pulse rounded-lg bg-slate-200/75 dark:bg-slate-800/80" />
                <div className="h-3.5 w-48 animate-pulse rounded-lg bg-slate-200/75 dark:bg-slate-800/80" />
              </div>
              <div className="h-8 w-24 animate-pulse rounded-xl bg-slate-200/75 dark:bg-slate-800/80" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
