export function Chevron({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={`size-3.5 shrink-0 text-subtle transition-transform ${className}`} aria-hidden>
      <path d="M6 4l4 4-4 4"/>
    </svg>
  );
}

export function BranchIcon({ className = "size-4 text-muted" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={`shrink-0 ${className}`} aria-hidden>
      <circle cx="4.5" cy="3.5" r="1.5"/>
      <circle cx="4.5" cy="12.5" r="1.5"/>
      <circle cx="11.5" cy="5.5" r="1.5"/>
      <path d="M4.5 5v6M11.5 7c0 2.5-2 3-7 4"/>
    </svg>
  );
}

export function StackIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-4 shrink-0 text-muted" aria-hidden>
      <path d="M8 2l6 3-6 3-6-3 6-3z"/>
      <path d="M2 8l6 3 6-3M2 11l6 3 6-3"/>
    </svg>
  );
}

export function MonitorIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-3.5 shrink-0" aria-hidden>
      <rect x="2" y="3" width="12" height="8" rx="1.5"/>
      <path d="M6 14h4M8 11v3"/>
    </svg>
  );
}

export function SunIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="size-3.5 shrink-0" aria-hidden>
      <circle cx="8" cy="8" r="2.75"/>
      <path d="M8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9"/>
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-3.5 shrink-0" aria-hidden>
      <path d="M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1z"/>
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="size-3.5 shrink-0" aria-hidden>
      <path d="M8 3v10M3 8h10"/>
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0" aria-hidden>
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5"/>
    </svg>
  );
}

export function GlobeIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <circle cx="8" cy="8" r="6.25"/>
      <path d="M1.75 8h12.5M8 1.75c1.7 1.8 2.5 3.9 2.5 6.25S9.7 12.45 8 14.25C6.3 12.45 5.5 10.35 5.5 8S6.3 3.55 8 1.75z"/>
    </svg>
  );
}

export function ShieldIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M8 14.5s5-2.5 5-6.5V3.5L8 1.5 3 3.5V8c0 4 5 6.5 5 6.5z"/>
    </svg>
  );
}

export function KeyIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <circle cx="5" cy="10.5" r="3.25"/>
      <path d="M7.3 8.2 14 1.5M11 4.5l2 2M12.5 3l1.5 1.5"/>
    </svg>
  );
}

export function EyeIcon({ className = "size-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/>
      <circle cx="8" cy="8" r="2"/>
    </svg>
  );
}

export function LockIcon({ className = "size-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <rect x="3" y="7" width="10" height="7.5" rx="1.5"/>
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>
    </svg>
  );
}

export function CheckIcon({ className = "size-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M3 8.5l3 3 7-7"/>
    </svg>
  );
}
