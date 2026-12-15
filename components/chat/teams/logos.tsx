/** Simple brand marks for the chat app cards (decorative). */

export function TeamsLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="5" width="14" height="14" rx="2.5" fill="#5059C9" />
      <path d="M6 9h6M9 9v7" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="19" cy="7" r="2.5" fill="#7B83EB" />
      <path d="M17 11h4a1 1 0 0 1 1 1v3.5a3 3 0 0 1-3 3h-.5a3 3 0 0 1-1.5-.4z" fill="#7B83EB" />
    </svg>
  );
}

export function GoogleChatLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M4 4h13a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9l-5 3.5z" fill="#00AC47" />
      <path d="M8 9h8M8 13h5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
