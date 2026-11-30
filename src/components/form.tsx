import type { ComponentProps, ReactNode } from "react";
import { gateSteps, stepLabel } from "@/lib/helpers";
import type { ChoiceProps } from "@/types/dashboard.types";
import type { GateStep } from "@/types/shared.types";

export const inputClass =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none placeholder:text-subtle focus:border-accent focus:ring-3 focus:ring-accent-soft";

export function Field({ label, htmlFor, hint, note, children }: { label: string; htmlFor: string; hint?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {hint && <span className="ml-2 font-normal text-muted">{hint}</span>}
      </label>
      {children}
      {note && <span className="text-xs text-subtle">{note}</span>}
    </div>
  );
}

export function Switch({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm text-muted">{detail}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only"/>
      <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full bg-zinc-300 transition-colors peer-checked:bg-accent peer-focus-visible:ring-3 peer-focus-visible:ring-accent-soft after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4 dark:bg-zinc-600"/>
    </label>
  );
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select {...props} className={`${inputClass} appearance-none pr-10 ${className ?? ""}`}>
        {children}
      </select>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" aria-hidden>
        <path d="m4 6 4 4 4-4"/>
      </svg>
    </div>
  );
}

export function Choice({ name, value, title, detail, checked, defaultChecked, onChange }: ChoiceProps) {
  return (
    <label className="flex cursor-pointer gap-3 rounded-lg border p-3 hover:bg-hover has-checked:border-accent has-checked:bg-accent-soft">
      <input type="radio" name={name} value={value} checked={checked} defaultChecked={defaultChecked} onChange={onChange} className="mt-0.5 accent-accent"/>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted">{detail}</span>
      </span>
    </label>
  );
}

export function GateChoices({ defaultValue, hint }: { defaultValue: GateStep[]; hint: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">
        Review gates
        <span className="ml-2 font-normal text-muted">{hint}</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {gateSteps.map((step) => (
          <label key={step} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-hover has-checked:border-accent has-checked:bg-accent-soft">
            <input type="checkbox" name="pauseBefore" value={step} defaultChecked={defaultValue.includes(step)} className="accent-accent"/>
            Before {stepLabel(step)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{message}</p>;
}
