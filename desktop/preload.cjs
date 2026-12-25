const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('crucibleDesktop', {
  getSettings: () => ipcRenderer.invoke('desktop:get-settings'),
  saveSettings: (payload) => ipcRenderer.invoke('desktop:save-settings', payload),
  testApiKey: (apiKey) => ipcRenderer.invoke('desktop:test-api-key', apiKey),
  continueOffline: () => ipcRenderer.invoke('desktop:continue-offline'),
  openEnvFile: () => ipcRenderer.invoke('desktop:open-env-file'),
  openAppDataFolder: () => ipcRenderer.invoke('desktop:open-appdata-folder'),
  openRunsFolder: () => ipcRenderer.invoke('desktop:open-runs-folder'),
  closeSettingsWindow: () => ipcRenderer.invoke('desktop:close-settings-window'),
})
