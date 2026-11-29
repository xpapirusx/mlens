# User themes

mLens ships its built-in themes in CSS. A user theme is one YAML or JSON file in
the `themes` folder of the app data directory:

- macOS: `~/Library/Application Support/mLens/themes`
- Linux: `~/.config/mLens/themes`
- Windows: `%APPDATA%\mLens\themes`

Settings → **Appearance → Color theme** imports files, opens the gallery and
exports any user theme. Files dropped into the folder are picked up while mLens
runs; an invalid file is listed with its error and ignored.

## Format

```yaml
apiVersion: mlens.app/v1
kind: Theme
metadata:
  name: nord-test
spec:
  displayName: Nord test
  description: Cool north palette
  dark:
    colors:
      bg-base: "#2e3440"
      bg-surface: "#3b4252"
      bg-elevated: "#434c5e"
      text-primary: "#eceff4"
      text-secondary: "#d8dee9"
      text-tertiary: "#aebacf"
      color-brand: "#88c0d0"
      border-default: "#4c566a"
    terminalColors:
      background: "#2e3440"
      foreground: "#eceff4"
      brightBlue: "#8fbcbb"
  light:
    colors:
      bg-base: "#eceff4"
      bg-surface: "#ffffff"
      text-primary: "#2e3440"
      color-brand: "#5e81ac"
```

- At least one of `spec.dark` / `spec.light` is required. A single variant is
  always shown in that mode.
- `colors` keys are CSS token names without the leading `--`. Only color tokens
  are accepted (`bg-*`, `text-*`, `border-*`, `color-*`, `status-*`, `danger-*`,
  `selection-*`, `chart-*`, `terminal-*`, `ansi-*`, `accent*`, `brand-*`).
  Fonts, spacing, radii, motion and shell geometry cannot be themed.
- Values are hex colors: `#rgb`, `#rrggbb` or `#rrggbbaa`.
- `terminalColors` keys are the xterm palette names (`background`, `foreground`,
  `cursor`, `black` … `brightWhite`).
- `metadata.name` is the stable id: lowercase letters, digits and dashes, up to
  63 characters. `displayName` is what the gallery shows.

The JSON Schema is `../schemas/mlens-theme-v1.schema.json`. Exported files carry a
header pointing at it; VS Code's YAML extension can validate the file.

Themes inherit Radar's base tokens for anything they leave out, so a file can
start with three colors and grow. The editor and logs follow the light/dark
variant; custom terminal colors are applied to xterm.
