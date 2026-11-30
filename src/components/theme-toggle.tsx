"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "@/components/icons";
import { themeChoices } from "@/lib/helpers";
import { setThemeChoice, useThemeChoice } from "@/lib/theme";

const choiceDetails = {
  system: { label: "System theme", icon: <MonitorIcon/> },
  light: { label: "Light theme", icon: <SunIcon/> },
  dark: { label: "Dark theme", icon: <MoonIcon/> }
}

export function ThemeToggle() {
  const current = useThemeChoice();

  return (
    <div role="radiogroup" aria-label="Theme" className="flex shrink-0 items-center gap-0.5 rounded-lg border bg-background p-0.5">
      {themeChoices.map((choice) => {
        const active = choice === current;
        return (
          <button
            key={choice}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={choiceDetails[choice].label}
            title={choiceDetails[choice].label}
            onClick={() => setThemeChoice(choice)}
            className={`flex size-6 items-center justify-center rounded-md ${active ? "bg-hover text-foreground" : "text-subtle hover:text-foreground"}`}
          >
            {choiceDetails[choice].icon}
          </button>
        );
      })}
    </div>
  );
}
