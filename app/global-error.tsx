"use client";

// Replaces the root layout when it fails, so it must render its own <html>/<body>
// and can't rely on the app's CSS. Styles are inline; no error details are shown.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          background: "#ffffff",
          color: "#0f172a",
        }}
      >
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em", margin: 0 }}>Something went wrong</h1>
          <p style={{ color: "#64748b", fontSize: 14, lineHeight: 1.6, marginTop: 12 }}>
            The app hit an unexpected error. Please try again in a moment.
          </p>
          {error.digest && (
            <p style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, color: "#64748b", background: "#f1f5f9", border: "1px solid #e2e8f0", borderRadius: 6, display: "inline-block", padding: "2px 8px", marginTop: 12 }}>
              Ref: {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              marginTop: 24,
              background: "#2563eb",
              color: "#fff",
              border: 0,
              borderRadius: 8,
              padding: "9px 16px",
              fontSize: 14,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
