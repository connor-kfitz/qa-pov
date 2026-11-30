import { useSyncExternalStore } from "react";
import { themeChangeEvent, themeChoices, themeKey } from "@/lib/helpers";
import type { ThemeChoice } from "@/types/dashboard.types";

export function useThemeChoice() {
  return useSyncExternalStore<ThemeChoice>(subscribe, stored, () => "system");
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(themeKey);
    else localStorage.setItem(themeKey, choice);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(themeChangeEvent));
}

function subscribe(listener: () => void) {
  window.addEventListener(themeChangeEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(themeChangeEvent, listener);
    window.removeEventListener("storage", listener);
  }
}

function stored(): ThemeChoice {
  try {
    const value = localStorage.getItem(themeKey);
    return themeChoices.find((choice) => choice === value) ?? "system";
  } catch {
    return "system";
  }
}
