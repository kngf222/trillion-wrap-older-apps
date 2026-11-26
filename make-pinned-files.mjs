// make-pinned-files.mjs
//
// Makes this repo's pinned-files.json "packages" and each card's package list from the apps' own npm lockfiles,
// with the Workshop's own lockfile-to-pins code (trillion-workshop test-helpers/pinned-files.mjs: treeOf and
// writePinnedFiles; each archive is checked against the lockfile's sha512, then pinned by BLAKE3).
//
//   node make-pinned-files.mjs
//
// A package published for one system only (os/cpu in the lockfile, such as @esbuild/darwin-arm64) is pinned under
// that system's key, macos-aarch64, not under "any", so another computer refuses the tool instead of running it broken.

import { readFileSync, writeFileSync } from "node:fs";
import { treeOf, writePinnedFiles, SCRIPTS_NOT_NEEDED } from "/Users/brianakhtar/dev/trillion-workshop/test-helpers/pinned-files.mjs";

const here = new URL(".", import.meta.url).pathname;
const lockOf = (path) => JSON.parse(readFileSync(path, "utf8"));

// Read in esbuild 0.27.7 install.js, Nov 26 2026: with its platform package present, the script only hard-links
// that binary over bin/esbuild to start faster; lib/main.js finds the binary through require.resolve at run time.
const notNeeded = {
  ...SCRIPTS_NOT_NEEDED,
  "node_modules/esbuild": "postinstall `node install.js` only hard-links the platform binary over bin/esbuild when @esbuild/<platform> is present; lib/main.js resolves the binary itself (read in 0.27.7, Nov 26 2026).",
};

// Each tool: the lockfile its app installs from, the modules it imports, and the one-system packages it needs here.
const TOOLS = [
  {
    id: "tool:scorefast-find-checkout-session",
    card: "tools/scorefast-find-checkout-session/tool-rows.json",
    lock: "/Users/brianakhtar/dev/app_scorefast/package-lock.json",
    modules: ["stripe"],
    systemOnly: [],
  },
  {
    id: "tool:local-poker-play-one-hand",
    card: "tools/local-poker/tool-rows.json",
    lock: "/Users/brianakhtar/dev/local-poker/package-lock.json",
    modules: ["vite", "ws", "@vitejs/plugin-react"],
    systemOnly: ["node_modules/@esbuild/darwin-arm64", "node_modules/@rollup/rollup-darwin-arm64"],
  },
  {
    id: "tool:local-poker-start-the-table",
    card: "tools/local-poker/tool-rows.json",
    lock: "/Users/brianakhtar/dev/local-poker/package-lock.json",
    modules: ["vite", "ws", "@vitejs/plugin-react"],
    systemOnly: ["node_modules/@esbuild/darwin-arm64", "node_modules/@rollup/rollup-darwin-arm64"],
  },
];

const chosen = {}; // lockfile key -> lockfile entry, across every tool
const keysOf = {}; // tool id -> its lockfile keys
for (const tool of TOOLS) {
  const packages = lockOf(tool.lock).packages;
  const keys = new Set(tool.systemOnly);
  // Type-only packages (@types/*, and undici-types, which only @types/node needs) are never loaded when node runs
  // the code, and stripe 13 lists @types/node as a dependency at another version than vite's, so they are left out.
  const typesOnly = (key) => /(^|\/)node_modules\/(@types\/[^/]+|undici-types)$/.test(key);
  for (const module of tool.modules) for (const key of treeOf(packages, module, notNeeded)) if (!typesOnly(key)) keys.add(key);
  for (const key of keys) {
    const entry = packages[key];
    if (!entry) throw new Error(`${tool.lock} has no ${key}`);
    if (chosen[key] && chosen[key].resolved !== entry.resolved) throw new Error(`${key} is at two versions across the apps' lockfiles`);
    chosen[key] = entry;
  }
  keysOf[tool.id] = [...keys].sort();
}

const pinnedPath = `${here}pinned-files.json`;
const previous = JSON.parse(readFileSync(pinnedPath, "utf8"));
const fetchBytes = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};
const manifest = await writePinnedFiles({ lock: { packages: chosen }, previous, fetchBytes });
for (const [key, entry] of Object.entries(chosen)) {
  if ((entry.os || entry.cpu) && manifest.packages[key]?.fetch?.any) {
    if (!(entry.os ?? []).includes("darwin") || !(entry.cpu ?? []).includes("arm64")) throw new Error(`${key} is not a macOS arm64 package`);
    manifest.packages[key].fetch = { "macos-aarch64": manifest.packages[key].fetch.any };
  }
}
writeFileSync(pinnedPath, JSON.stringify(manifest, null, 2) + "\n");

// Each card's package_files: its own folder item(s) as written, then one item per package at /opt/<lockfile key>.
const layout = {};
const packageItems = (id) => keysOf[id].map((key) => ({ packages: [key], at: `/opt/${key}` }));
for (const card of [...new Set(TOOLS.map((tool) => tool.card))]) {
  const path = `${here}${card}`;
  const rows = JSON.parse(readFileSync(path, "utf8"));
  for (const record of rows.records) {
    const payload = record.payload;
    const own = payload.invoke.files.package_files.filter((item) => !item.packages);
    payload.invoke.files.package_files = keysOf[payload.id] ? [...own, ...packageItems(payload.id)] : own;
    layout[payload.id] = payload.invoke.files.package_files;
  }
  writeFileSync(path, JSON.stringify(rows, null, 2) + "\n");
}
const layoutPath = `${here}package-files.json`;
const allLayout = { ...JSON.parse(readFileSync(layoutPath, "utf8")), ...layout };
writeFileSync(layoutPath, JSON.stringify(allLayout, null, 2) + "\n");

console.log(JSON.stringify({ pinned: Object.keys(chosen).length, per_tool: Object.fromEntries(Object.entries(keysOf).map(([id, keys]) => [id, keys.length])) }));
