// Optional local desktop runner for testing-buddy.
//
// A thin Electron shell over the same dependency-free CLI: pick a repository,
// run the analyzer, and view the markdown report. Use this when you want a
// stable local tool instead of (or alongside) the GitHub Actions integration.
//
//   cd electron && npm install && npm start
//
// The heavy lifting stays in ../src — this file only wires UI to the CLI so the
// two surfaces never diverge.

const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const { execFile } = require("node:child_process");
const path = require("node:path");

const CLI = path.join(__dirname, "..", "bin", "testing-buddy.mjs");

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 800,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}

ipcMain.handle("pick-repo", async () => {
  const res = await dialog.showOpenDialog({ properties: ["openDirectory"] });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle("analyze", async (_evt, { repo, since }) => {
  const args = ["analyze", "--repo", repo, "--format", "md"];
  if (since) args.push("--since", since);
  return new Promise((resolve) => {
    execFile(
      process.execPath, // node bundled with electron
      [CLI, ...args],
      { maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
      (err, stdout, stderr) => {
        if (err) resolve({ ok: false, output: stderr || String(err) });
        else resolve({ ok: true, output: stdout });
      },
    );
  });
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
