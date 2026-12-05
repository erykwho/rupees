"use client";

import { useEffect } from "react";
import {
  claimOneShotDeploySkewReload,
  isDeploySkewError,
} from "@/lib/error-recovery";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    if (
      isDeploySkewError(error) &&
      claimOneShotDeploySkewReload({
        currentPath:
          typeof window !== "undefined" ? window.location.pathname : "/",
      })
    ) {
      window.location.reload();
      return;
    }
    console.error("[rupees] Unhandled global error:", error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          backgroundColor: "var(--background, #f6f7f9)",
          color: "var(--foreground, #0f172a)",
          fontFamily:
            'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "380px",
            borderRadius: "16px",
            backgroundColor: "var(--color-white, #ffffff)",
            border: "1px solid var(--color-slate-200, rgba(15, 23, 42, 0.08))",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 600 }}>
            Algo deu errado
          </h1>
          <p
            style={{
              marginTop: "8px",
              marginBottom: "20px",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "var(--color-slate-500, #64748b)",
            }}
          >
            Ocorreu um erro inesperado no aplicativo. Seus dados continuam
            seguros — tente novamente ou recarregue a página.
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "10px",
            }}
          >
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                height: "44px",
                borderRadius: "12px",
                border:
                  "1px solid var(--color-slate-200, rgba(15, 23, 42, 0.12))",
                backgroundColor: "var(--color-slate-50, #f8fafc)",
                color: "var(--color-slate-700, #334155)",
                fontSize: "13px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              Recarregar app
            </button>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                height: "44px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: "var(--color-brand-600, #059669)",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Tentar novamente
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
