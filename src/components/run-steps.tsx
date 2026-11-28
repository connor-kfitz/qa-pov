import { formatCost, stepLabel, stepStates, stepsFor } from "@/lib/helpers";
import type { StepCosts, StepState } from "@/types/dashboard.types";
import type { Run } from "@/types/shared.types";

const stateClasses: Record<StepState, { dot: string; text: string }> = {
  done: { dot: "bg-emerald-500 ring-emerald-500", text: "text-foreground" },
  current: { dot: "animate-pulse bg-sky-500 ring-sky-500", text: "font-medium text-sky-700 dark:text-sky-300" },
  paused: { dot: "bg-transparent ring-violet-500", text: "font-medium text-violet-700 dark:text-violet-300" },
  failed: { dot: "bg-red-500 ring-red-500", text: "font-medium text-red-700 dark:text-red-300" },
  blocked: { dot: "bg-amber-500 ring-amber-500", text: "font-medium text-amber-800 dark:text-amber-300" },
  cancelled: { dot: "bg-zinc-400 ring-zinc-400 dark:bg-zinc-500 dark:ring-zinc-500", text: "font-medium text-muted" },
  pending: { dot: "bg-transparent ring-line", text: "text-subtle" }
}

export function RunSteps({ run, costs = {} }: { run: Run; costs?: StepCosts }) {
  const states = stepStates(run);
  const steps = stepsFor(run.scenario);

  return (
    <ol className={`grid gap-x-2 gap-y-4 ${steps.length === 6 ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-4"}`}>
      {steps.map((step, i) => (
        <li key={step} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className={`size-2.5 shrink-0 rounded-full ring-2 ring-inset ${stateClasses[states[i]].dot}`}/>
            {i < steps.length - 1 && <span className={`h-px flex-1 ${states[i] === "done" ? "bg-emerald-500/50" : "bg-line"}`}/>}
          </div>
          <div className="flex flex-col">
            <span className={`text-sm ${stateClasses[states[i]].text}`}>{stepLabel(step)}</span>
            {costs[step] !== undefined && <span className="text-xs text-muted tabular-nums">{formatCost(costs[step])}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}
