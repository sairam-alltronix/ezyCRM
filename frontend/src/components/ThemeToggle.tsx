import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={compact ? "h-9 w-9 rounded-lg px-0 text-muted-foreground hover:bg-muted hover:text-foreground" : "h-9 w-9 px-0 sm:h-7 sm:w-auto sm:px-2.5"}
      onClick={toggleTheme}
      aria-pressed={theme === "light"}
      aria-label={`Switch to ${nextTheme} theme`}
      title={`Switch to ${nextTheme} theme`}
      data-testid="theme-toggle"
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
      {!compact && <span className="hidden sm:inline">{theme === "dark" ? "Light mode" : "Dark mode"}</span>}
    </Button>
  );
}
