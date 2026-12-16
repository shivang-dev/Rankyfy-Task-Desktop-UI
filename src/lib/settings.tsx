import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";

/** How this person likes the app. Kept on this computer. */
export interface Settings {
  theme: "system" | "light" | "dark";
  /** Text and interface size, 0.8 to 1.5. */
  zoom: number;
  density: "comfortable" | "compact";
  /** Enter sends and Shift+Enter breaks a line, or Ctrl/⌘+Enter sends. */
  sendWith: "enter" | "mod-enter";
  /** Open the details panel with each conversation on wide windows. */
  detailsByDefault: boolean;
  /** Flash the window or dock when a message arrives in the background. */
  flashOnMessage: boolean;
  /** Show a notification for what arrives in the background. */
  notify: boolean;
  /** Play a sound for what arrives. */
  sound: boolean;
  /** Have a voice read task alerts. */
  speak: boolean;
  /** Shake the app for what arrives. */
  shake: boolean;
  /** Closing the window leaves the app in the tray, so alerts keep coming. */
  keepRunning: boolean;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
}

const KEY = "rankyfy:desktop:settings";
export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5];
export const SIDEBAR_MIN = 220;
export const SIDEBAR_MAX = 420;

const DEFAULTS: Settings = {
  theme: "system",
  zoom: 1,
  density: "comfortable",
  sendWith: "enter",
  detailsByDefault: true,
  flashOnMessage: true,
  notify: true,
  sound: true,
  speak: true,
  shake: true,
  keepRunning: true,
  sidebarWidth: 288,
  sidebarCollapsed: false,
};

function read(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

interface SettingsApi {
  settings: Settings;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  zoomBy: (step: -1 | 1) => void;
  reset: () => void;
}

const SettingsContext = createContext<SettingsApi | null>(null);

function applyZoom(zoom: number) {
  if (isTauri()) {
    void getCurrentWebview()
      .setZoom(zoom)
      .catch(() => ((document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(zoom)));
  } else {
    (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(zoom);
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(read);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* storage blocked */
    }
  }, [settings]);

  // Theme: the chosen one, or the system's, followed live.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = settings.theme === "dark" || (settings.theme === "system" && media.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme]);

  useEffect(() => applyZoom(settings.zoom), [settings.zoom]);
  useEffect(() => {
    document.documentElement.dataset.density = settings.density;
  }, [settings.density]);

  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((now) => ({ ...now, [key]: value })), []);
  const zoomBy = useCallback((step: -1 | 1) => {
    setSettings((now) => {
      const at = ZOOM_STEPS.findIndex((z) => z >= now.zoom - 0.001);
      const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, (at < 0 ? 2 : at) + step))];
      return { ...now, zoom: next };
    });
  }, []);
  const reset = useCallback(() => setSettings(DEFAULTS), []);

  // Ctrl/⌘ with + − 0 sizes the app, like a browser.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomBy(1);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomBy(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        set("zoom", 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, set]);

  return <SettingsContext.Provider value={{ settings, set, zoomBy, reset }}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsApi {
  const api = useContext(SettingsContext);
  if (!api) throw new Error("useSettings outside SettingsProvider");
  return api;
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";
