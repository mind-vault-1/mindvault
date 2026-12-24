import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

const STORAGE_KEY = "mindvault-theme";

function getInitialTheme(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "light" || stored === "dark") return stored;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Tracks the active light/dark theme, applies it to the document root (so
 * Tailwind's `dark:` variants take effect), and persists the user's choice to
 * localStorage so it survives a reload.
 *
 * @returns The active `theme` and a `toggleTheme` function that switches
 * between light and dark.
 */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === "dark" ? "light" : "dark"));

  return { theme, toggleTheme };
}
