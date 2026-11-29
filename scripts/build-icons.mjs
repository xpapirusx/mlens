/*
 * Rasterises build/icon.svg into the icon files electron-builder packages:
 *
 *   build/icon.png                  1024×1024 — Windows .ico / macOS .icns source
 *   build/icons/<size>x<size>.png   Linux hicolor set (16 … 1024)
 *
 * A single PNG is not enough for Linux: the "set" converter returns it as-is,
 * so the .deb would ship one 1024×1024 file while the desktop entry asks the
 * theme for `mlens` at 16–512 px. The size-named set lands in the matching
 * hicolor directories instead.
 *
 * The SVG is drawn through Chromium's canvas so every platform gets the same
 * anti-aliased result, and the corners outside the rounded square stay fully
 * transparent (an opaque white PNG shows white tabs in the Windows taskbar and
 * on dark Linux docks).
 *
 * Usage: pnpm icons   (or: electron scripts/build-icons.mjs)
 */
import electron from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { app, BrowserWindow } = electron;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SVG_PATH = path.join(ROOT, "build", "icon.svg");
const PNG_PATH = path.join(ROOT, "build", "icon.png");
const ICONS_DIR = path.join(ROOT, "build", "icons");
const MASTER_SIZE = 1024;
const SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const RENDER = `(async () => {
  const svgText = __SVG__;
  const sizes = __SIZES__;
  const master = __MASTER__;
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("icon.svg failed to load"));
    img.src = url;
  });
  const source = document.createElement("canvas");
  source.width = source.height = master;
  const sourceCtx = source.getContext("2d");
  sourceCtx.imageSmoothingEnabled = true;
  sourceCtx.imageSmoothingQuality = "high";
  sourceCtx.drawImage(img, 0, 0, master, master);
  URL.revokeObjectURL(url);

  const output = {};
  for (const size of sizes) {
    // Halve repeatedly, then land on the exact size: one big downscale from
    // 1024 to 16 px smears the thin lens strokes.
    let step = source;
    while (step.width / 2 >= size) {
      const half = document.createElement("canvas");
      half.width = half.height = step.width / 2;
      const halfCtx = half.getContext("2d");
      halfCtx.imageSmoothingEnabled = true;
      halfCtx.imageSmoothingQuality = "high";
      halfCtx.drawImage(step, 0, 0, half.width, half.height);
      step = half;
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(step, 0, 0, size, size);
    output[size] = canvas.toDataURL("image/png");
  }
  return output;
})()`;

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 200,
    height: 200,
    show: false,
    transparent: true,
    webPreferences: { backgroundThrottling: false },
  });

  try {
    await win.loadURL("about:blank");
    const svg = fs.readFileSync(SVG_PATH, "utf8");
    const rendered = await win.webContents.executeJavaScript(
      RENDER.replace("__SVG__", JSON.stringify(svg))
        .replace("__SIZES__", JSON.stringify(SIZES))
        .replace("__MASTER__", String(MASTER_SIZE)),
    );

    fs.mkdirSync(ICONS_DIR, { recursive: true });
    for (const [size, dataUrl] of Object.entries(rendered)) {
      const base64 = String(dataUrl).split(",")[1] ?? "";
      const png = Buffer.from(base64, "base64");
      if (png.length === 0 || png[0] !== 0x89) throw new Error(`canvas returned no PNG for ${size}px`);
      const target = Number(size) === MASTER_SIZE ? PNG_PATH : path.join(ICONS_DIR, `${size}x${size}.png`);
      fs.writeFileSync(target, png);
      console.log(`[icons] ${path.relative(ROOT, target)} (${size}×${size}, ${png.length} bytes)`);
    }
    app.exit(0);
  } catch (error) {
    console.error(`[icons] ${error instanceof Error ? error.message : String(error)}`);
    app.exit(1);
  }
});

