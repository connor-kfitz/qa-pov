import { Select, inputClass } from "@/components/form";
import { savedSecretMask } from "@/lib/helpers";

export function BranchSelect({ id, value, branches, placeholder, onChange, required = true }: { id: string; value: string; branches: string[]; placeholder: string; onChange: (branch: string) => void; required?: boolean }) {
  if (branches.length === 0) {
    return <input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${inputClass} font-mono`} required={required}/>;
  }

  const options = value && !branches.includes(value) ? [value, ...branches] : branches;
  return (
    <Select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="font-mono" required={required}>
      {!value && <option value="">Pick a branch</option>}
      {options.map((branch) => (
        <option key={branch} value={branch}>
          {branch}
        </option>
      ))}
    </Select>
  );
}

export function SecretInput({ id, name, label, type = "password", envName, saved, value, onChange }: { id: string; name?: string; label: string; type?: "password" | "email"; envName?: string; saved: boolean; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex items-center justify-between gap-2 text-xs font-medium">
        {label}
        <span className={`font-normal ${saved ? "text-emerald-700 dark:text-emerald-400" : "text-subtle"}`}>{saved ? "Saved" : "Not set"}</span>
      </label>
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => value === savedSecretMask && event.target.select()}
        autoComplete={type === "password" ? "new-password" : "off"}
        placeholder={saved ? "Leave blank to keep the saved value" : "Not set yet"}
        className={inputClass}
      />
      {envName && <span className="font-mono text-[11px] text-subtle">{envName}</span>}
    </div>
  );
}
