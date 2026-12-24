import {
  DEFAULT_THEME,
  getThemePreference,
  setThemePreference,
  watchSystemTheme,
  type ThemePreference,
} from "@hungernet/api-client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { IconButton } from "./Button";
import { Menu, MenuLabel, MenuRadio } from "./Overlay";
import { SegmentedControl } from "./Navigation";

const OPTIONS = [
  { value: "dark" as const, label: "Dark", icon: <Moon size={16} /> },
  { value: "light" as const, label: "Light", icon: <Sun size={16} /> },
  { value: "system" as const, label: "System", icon: <Monitor size={16} /> },
];

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hn:theme", onChange);
  const unwatch = watchSystemTheme();
  return () => {
    window.removeEventListener("hn:theme", onChange);
    unwatch();
  };
}

/** Current preference, kept in sync across components and with the OS while "system". */
export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  // Prerendered pages are the same for everyone, so they start from the default.
  const preference = useSyncExternalStore(subscribe, getThemePreference, () => DEFAULT_THEME);
  return [preference, setThemePreference];
}

/** Compact header control (platform apps). */
export function ThemeToggle() {
  const [preference, setPreference] = useThemePreference();
  const current = OPTIONS.find((option) => option.value === preference) ?? OPTIONS[0];
  return (
    <Menu
      minWidth="10rem"
      trigger={<IconButton label={`Theme: ${current.label}`} icon={current.icon} tooltip={false} />}
    >
      <MenuLabel>Appearance</MenuLabel>
      <MenuRadio value={preference} onValueChange={setPreference} options={OPTIONS} />
    </Menu>
  );
}

/** Full-width segmented control (Account → Appearance). */
export function ThemeSegmented() {
  const [preference, setPreference] = useThemePreference();
  return (
    <SegmentedControl
      aria-label="Theme"
      value={preference}
      onValueChange={setPreference}
      options={OPTIONS.map((option) => ({ value: option.value, label: option.label, icon: option.icon }))}
    />
  );
}
