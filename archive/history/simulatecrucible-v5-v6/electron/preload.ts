import { contextBridge, ipcRenderer } from 'electron'

// The renderer cannot specify a destination path or supply file contents.
contextBridge.exposeInMainWorld('simulatecrucible', {
  saveSummaryPdf: (title: string): Promise<boolean> => ipcRenderer.invoke('save-summary-pdf', title),
  connection: (): Promise<{ apiUrl: string; token: string; mcpUrl: string }> => ipcRenderer.invoke('connection'),
})
