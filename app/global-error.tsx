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
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif",
          background: "#fcfcfe",
          color: "#1c1c24",
        }}
      >
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em", margin: 0 }}>Something went wrong</h1>
          <p style={{ color: "#6e6e80", fontSize: 15, lineHeight: 1.6, marginTop: 12 }}>
            The app hit an unexpected error. Please try again in a moment.
          </p>
          {error.digest && (
            <p style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, color: "#8a8a9c", marginTop: 12 }}>
              Ref: {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              marginTop: 24,
              background: "#3b2fa6",
              color: "#fff",
              border: 0,
              borderRadius: 10,
              padding: "10px 20px",
              fontSize: 14,
              fontWeight: 600,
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
