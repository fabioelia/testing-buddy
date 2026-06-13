const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("buddy", {
  pickRepo: () => ipcRenderer.invoke("pick-repo"),
  analyze: (opts) => ipcRenderer.invoke("analyze", opts),
});
