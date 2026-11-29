export default function SobreLoading() {
  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="space-y-1.5">
          <div className="h-6 w-40 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-3.5 w-64 animate-pulse rounded-md bg-slate-100 dark:bg-slate-800/70" />
        </div>
      </div>

      <div className="h-10 w-full animate-pulse rounded-xl bg-slate-200/80 sm:w-80 dark:bg-slate-800" />

      <div className="h-32 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
      <div className="h-56 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
      <div className="h-56 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
    </div>
  );
}
