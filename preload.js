// Preload script: expose a minimal, safe API surface to the renderer without enabling full Node integration.
// In this project the UI is static, but this sets up a pattern for future expansion.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('mcpAgent', {
  version: '0.1.0',
  // Future: add IPC invoke wrappers for consent logs, status, etc.
});
