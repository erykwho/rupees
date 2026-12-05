"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Lock, RefreshCw, WifiOff } from "lucide-react";
import { RupeesLogo } from "@/components/rupees-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_NAV_ITEMS } from "@/lib/navigation";
import { readSessionMeta } from "@/lib/offline/db";
import { listCachedRoutesFromCacheStorage } from "@/lib/offline/prewarm";

function OfflinePageContent() {
  const searchParams = useSearchParams();
  const isLocked = searchParams.get("locked") === "1";

  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cachedRoutes, setCachedRoutes] = useState<string[]>([]);

  useEffect(() => {
    if (isLocked) return;
    let cancelled = false;

    void (async () => {
      const session = await readSessionMeta();
      if (!session?.activeUserId) return;

      const fromCache = await listCachedRoutesFromCacheStorage(
        session.activeUserId
      );
      const validRoutes = fromCache.filter(
        (route) =>
          route !== "/offline" && route !== "/login" && route !== "/unlock"
      );

      if (!cancelled) {
        setCachedRoutes(validRoutes);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocked]);

  useEffect(() => {
    function handleOnline() {
      void handleReconnect();
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocked]);

  async function handleReconnect() {
    if (checking) return;
    setChecking(true);
    setStatusMessage(null);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch("/api/health", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.ok) {
          window.location.replace(isLocked ? "/unlock" : "/");
          return;
        }
      } finally {
        window.clearTimeout(timer);
      }
      setStatusMessage("Servidor indisponível no momento. Tente novamente em instantes.");
    } catch {
      setStatusMessage("Ainda sem sinal de internet. Verifique sua conexão.");
    } finally {
      setChecking(false);
    }
  }

  const availableNavItems = APP_NAV_ITEMS.filter((item) =>
    cachedRoutes.includes(item.href)
  );

  return (
    <div className="pt-safe relative mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-5 py-8 text-center">
      <div className="pt-safe absolute right-4 top-4">
        <ThemeToggle className="h-9 w-9 rounded-xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900" />
      </div>
      <div className="w-full rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/60">
          <RupeesLogo className="h-9 w-9" />
        </div>

        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          {isLocked ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              <span>Bloqueio de segurança ativo</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5" />
              <span>Sem conexão com a internet</span>
            </>
          )}
        </div>

        <h1 className="mt-3 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {isLocked
            ? "Aplicativo bloqueado offline"
            : "Esta tela ainda não está salva offline"}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          {isLocked
            ? "O tempo de desbloqueio expirou enquanto você estava sem internet. Para proteger seus dados financeiros, reconecte-se para desbloquear com PIN ou biometria."
            : "Você está sem internet no momento. Seus dados continuam seguros — tente reconectar ou acesse uma das telas já salvas neste dispositivo."}
        </p>

        {!isLocked && availableNavItems.length > 0 && (
          <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left dark:border-slate-800 dark:bg-slate-800/40">
            <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Telas disponíveis offline
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {availableNavItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:text-brand-300"
                >
                  {item.fullLabel}
                </a>
              ))}
            </div>
          </div>
        )}

        {statusMessage && (
          <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
            {statusMessage}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleReconnect()}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Verificando conexão..." : "Tentar reconectar"}
          </button>

          {!isLocked && (
            <button
              type="button"
              onClick={() => window.history.back()}
              className="flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Voltar para tela anterior
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OfflinePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center px-6 text-center text-sm text-slate-500">
          Carregando modo offline...
        </div>
      }
    >
      <OfflinePageContent />
    </Suspense>
  );
}
