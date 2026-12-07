import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type Theme = "dark" | "light";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  applyCompanyLogoTheme: (enabled: boolean, logoDataUrl: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "alltronix-theme";
const BRAND_COLOR_KEY = "ezycrm-logo-accent";

function setAccent(color?: string) {
  const root = document.documentElement;
  const properties = ["--primary", "--ring", "--sidebar-primary", "--sidebar-ring", "--chart-1"];
  if (!color) {
    properties.forEach((property) => root.style.removeProperty(property));
    root.style.removeProperty("--primary-foreground");
    root.style.removeProperty("--sidebar-primary-foreground");
    return;
  }
  const [r, g, b] = color.match(/[\da-f]{2}/gi)!.map((part) => parseInt(part, 16));
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const foreground = luminance > 0.62 ? "#0f172a" : "#ffffff";
  properties.forEach((property) => root.style.setProperty(property, color));
  root.style.setProperty("--primary-foreground", foreground);
  root.style.setProperty("--sidebar-primary-foreground", foreground);
}

function dominantLogoColor(dataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 48;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, 48, 48);
        const pixels = context.getImageData(0, 0, 48, 48).data;
        const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
        for (let i = 0; i < pixels.length; i += 4) {
          const [r, g, b, alpha] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
          if (alpha < 150) continue;
          const max = Math.max(r, g, b), min = Math.min(r, g, b), brightness = (r + g + b) / 3;
          if (max - min < 35 || brightness < 45 || brightness > 242) continue;
          const qr = Math.round(r / 32), qg = Math.round(g / 32), qb = Math.round(b / 32);
          const key = `${qr},${qg},${qb}`;
          const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
          bucket.count++; bucket.r += r; bucket.g += g; bucket.b += b;
          buckets.set(key, bucket);
        }
        const winner = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
        if (!winner) return resolve(null);
        const hex = [winner.r, winner.g, winner.b].map((value) => Math.round(value / winner.count).toString(16).padStart(2, "0")).join("");
        resolve(`#${hex}`);
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

function readTheme(): Theme {
  let theme: Theme = "light";
  try {
    theme = localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    // The default theme remains available if browser storage is disabled.
  }
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
  return theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const brandRequest = useRef(0);

  const applyCompanyLogoTheme = (enabled: boolean, logoDataUrl: string) => {
    const request = ++brandRequest.current;
    if (!enabled || !logoDataUrl) {
      setAccent();
      try { localStorage.removeItem(BRAND_COLOR_KEY); } catch { /* optional cache */ }
      return;
    }
    void dominantLogoColor(logoDataUrl).then((color) => {
      if (request !== brandRequest.current) return;
      setAccent(color ?? undefined);
      try {
        if (color) localStorage.setItem(BRAND_COLOR_KEY, color);
        else localStorage.removeItem(BRAND_COLOR_KEY);
      } catch { /* optional cache */ }
    });
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Theme still applies for this session when browser storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    try {
      const cachedColor = localStorage.getItem(BRAND_COLOR_KEY) ?? localStorage.getItem("ezyflow-logo-accent");
      if (cachedColor && /^#[0-9a-f]{6}$/i.test(cachedColor)) setAccent(cachedColor);
    } catch { /* server settings will apply the brand color */ }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme: () => setTheme((value) => value === "dark" ? "light" : "dark"), applyCompanyLogoTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
