import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const STAGE_DIR = path.join(DIST_DIR, "_stage");
const ZIP_PATH = path.join(DIST_DIR, "22hours-ofc-bot-deploy.zip");

fs.rmSync(STAGE_DIR, { recursive: true, force: true });
fs.rmSync(ZIP_PATH, { force: true });
fs.mkdirSync(STAGE_DIR, { recursive: true });

const itemsToCopy = [
  "index.js",
  "package.json",
  "package-lock.json",
  ".env.example",
  "src",
];

for (const item of itemsToCopy) {
  const srcPath = path.join(ROOT_DIR, item);
  const dstPath = path.join(STAGE_DIR, item);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, dstPath, { recursive: true });
  }
}

// Preserve current live XP & voice streak data
const progressFile = path.join(ROOT_DIR, "data", "progress.json");
if (fs.existsSync(progressFile)) {
  fs.mkdirSync(path.join(STAGE_DIR, "data"), { recursive: true });
  fs.copyFileSync(progressFile, path.join(STAGE_DIR, "data", "progress.json"));
}

// Create clean POSIX-path zip (forward slashes) so Linux panels (Wispbyte/Bot-Hosting) unzip cleanly
execFileSync(
  "python",
  [
    "-c",
    [
      "import os, sys, zipfile",
      "stage, dst = sys.argv[1], sys.argv[2]",
      "with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zf:",
      "    for root, _, files in os.walk(stage):",
      "        for f in files:",
      "            full = os.path.join(root, f)",
      "            arc = os.path.relpath(full, stage).replace('\\\\', '/')",
      "            zf.write(full, arc)",
    ].join("\n"),
    STAGE_DIR,
    ZIP_PATH,
  ],
  { stdio: "inherit" }
);

fs.rmSync(STAGE_DIR, { recursive: true, force: true });
const sizeKb = (fs.statSync(ZIP_PATH).size / 1024).toFixed(1);
console.log(`Bundle deploy siap: ${ZIP_PATH} (${sizeKb} KB)`);
