/**
 * Theme id for the editor matching the shell's html classes. Read at mount
 * time; the shell re-applies the classes on a theme switch and remounts the
 * editors that care. Kept out of `monaco.ts` so reading the theme never loads
 * Monaco.
 */
export function editorThemeName(override?: string): string {
  if (typeof document === "undefined") return "mlens-dark";
  const root = document.documentElement;
  if (override) {
    if (override === "radar") return root.classList.contains("dark") ? "mlens-dark" : "mlens-light";
    return `mlens-${override}`;
  }
  if (root.classList.contains("theme-dracula")) return "mlens-dracula";
  if (root.classList.contains("theme-ayu-mirage")) return "mlens-ayu-mirage";
  if (root.classList.contains("theme-ayu")) return "mlens-ayu";
  if (root.classList.contains("theme-graphite")) return "mlens-graphite";
  if (root.classList.contains("theme-solarized")) return "mlens-solarized";
  if (root.classList.contains("theme-high-contrast")) return "mlens-high-contrast";
  if (root.classList.contains("theme-freelens")) return "mlens-freelens";
  if (root.classList.contains("theme-proton")) return "mlens-proton";
  if (root.classList.contains("theme-synthwave")) return "mlens-synthwave";
  if (root.classList.contains("theme-islands")) return "mlens-islands";
  if (root.classList.contains("theme-github")) return "mlens-github";
  if (root.classList.contains("theme-night-owl")) return "mlens-night-owl";
  if (root.classList.contains("theme-material")) return "mlens-material";
  if (root.classList.contains("theme-one-dark-pro")) return "mlens-one-dark-pro";
  if (root.classList.contains("theme-one-dark")) return "mlens-one-dark";
  if (root.classList.contains("theme-catppuccin")) return "mlens-catppuccin";
  if (root.classList.contains("theme-jellybeans")) return "mlens-jellybeans";
  if (root.classList.contains("theme-adwaita")) return "mlens-adwaita";
  if (root.classList.contains("theme-copilot")) return "mlens-copilot";
  if (root.classList.contains("theme-min")) return "mlens-min";
  if (root.classList.contains("theme-aura")) return "mlens-aura";
  if (root.classList.contains("theme-slack")) return "mlens-slack";
  if (root.classList.contains("theme-bluloco")) return "mlens-bluloco";
  if (root.classList.contains("theme-github-light")) return "mlens-github-light";
  if (root.classList.contains("theme-white")) return "mlens-white";
  if (root.classList.contains("theme-om")) return "mlens-om";
  if (root.classList.contains("theme-vim")) return "mlens-vim";
  if (root.classList.contains("theme-t-theme")) return "mlens-t-theme";
  if (root.classList.contains("theme-t-theme-black")) return "mlens-t-theme-black";
  if (root.classList.contains("theme-tg-theme")) return "mlens-tg-theme";
  if (root.classList.contains("theme-tg-theme-black")) return "mlens-tg-theme-black";
  if (root.classList.contains("theme-m-theme")) return "mlens-m-theme";
  if (root.classList.contains("theme-m-theme-black")) return "mlens-m-theme-black";
  return root.classList.contains("dark") ? "mlens-dark" : "mlens-light";
}
