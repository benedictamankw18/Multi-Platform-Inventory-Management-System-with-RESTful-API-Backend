// Sandboxed preload (CommonJS — ESM preloads are unsupported when `sandbox: true`).
// Exposes a narrow, typed barcode-scanner API to the renderer via contextBridge.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('inventoryScanner', {
  onBarcode(callback) {
    const listener = (_event, code) => {
      if (typeof callback === 'function' && typeof code === 'string') callback(code)
    }
    ipcRenderer.on('scanner:barcode', listener)
    return () => ipcRenderer.removeListener('scanner:barcode', listener)
  },

  setActive(active) {
    ipcRenderer.send('scanner:set-active', !!active)
  },

  getHidState() {
    return ipcRenderer.invoke('scanner:get-hid-state')
  },

  listHidDevices() {
    return ipcRenderer.invoke('scanner:list-hid-devices')
  },

  setHidDevice(device) {
    return ipcRenderer.invoke('scanner:set-hid-device', device)
  },

  clearHidDevice() {
    return ipcRenderer.invoke('scanner:clear-hid-device')
  },
})

contextBridge.exposeInMainWorld('inventoryPrinter', {
  getPrinters() {
    return ipcRenderer.invoke('printer:get-printers')
  },

  getConfig() {
    return ipcRenderer.invoke('printer:get-config')
  },

  setConfig(config) {
    return ipcRenderer.invoke('printer:set-config', config)
  },

  print(options) {
    return ipcRenderer.invoke('printer:print', options)
  },
})

contextBridge.exposeInMainWorld('inventoryUpdates', {
  getVersion() {
    return ipcRenderer.invoke('app:get-version')
  },
  check() {
    return ipcRenderer.invoke('updates:check')
  },
  download() {
    return ipcRenderer.invoke('updates:download')
  },
  install() {
    return ipcRenderer.invoke('updates:install')
  },
  onStatus(callback) {
    const listener = (_event, payload) => {
      if (typeof callback === 'function') callback(payload)
    }
    ipcRenderer.on('updates:status', listener)
    return () => ipcRenderer.removeListener('updates:status', listener)
  },
})

contextBridge.exposeInMainWorld('inventoryNotifications', {
  startWorker(payload) {
    return ipcRenderer.invoke('notifications:start-worker', payload)
  },
  stopWorker() {
    return ipcRenderer.invoke('notifications:stop-worker')
  },
  checkNow() {
    return ipcRenderer.invoke('notifications:check-now')
  },
  onOpen(callback) {
    const listener = () => {
      if (typeof callback === 'function') callback()
    }
    ipcRenderer.on('notifications:open', listener)
    return () => ipcRenderer.removeListener('notifications:open', listener)
  },
})
