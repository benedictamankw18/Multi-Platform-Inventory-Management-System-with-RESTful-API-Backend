export {}

declare global {
  interface HidDeviceInfo {
    path?: string
    vendorId: number
    productId: number
    product: string
    manufacturer: string
    usagePage?: number
    usage?: number
  }

  interface HidScannerState {
    supported: boolean
    connected: boolean
    status: string
    device: { vid: number; pid: number } | null
  }

  interface InventoryScannerBridge {
    onBarcode(cb: (code: string) => void): () => void
    setActive(active: boolean): void
    getHidState(): Promise<HidScannerState>
    listHidDevices(): Promise<HidDeviceInfo[]>
    setHidDevice(device: { vendorId: number; productId: number }): Promise<boolean>
    clearHidDevice(): Promise<boolean>
  }

  interface PrinterInfo {
    name: string
    deviceName: string
    isDefault: boolean
  }

  interface PrinterConfig {
    deviceName: string | null
    silent: boolean
  }

  interface PrintResult {
    success: boolean
    message: string
  }

  interface InventoryPrinterBridge {
    getPrinters(): Promise<PrinterInfo[]>
    getConfig(): Promise<PrinterConfig>
    setConfig(config: Partial<PrinterConfig>): Promise<PrinterConfig>
    print(options?: { deviceName?: string; silent?: boolean }): Promise<PrintResult>
  }

  interface UpdateCheckResult {
    ok: boolean
    current: string
    latest?: string
    updateAvailable?: boolean
    url?: string
    notes?: string
    checkedAt?: string
    message: string
    autoUpdate?: boolean
  }

  interface UpdateStatusPayload {
    state: 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error'
    version?: string
    percent?: number
    transferred?: number
    total?: number
    message?: string
  }

  interface InventoryUpdatesBridge {
    getVersion(): Promise<string>
    check(): Promise<UpdateCheckResult>
    download(): Promise<{ ok: boolean; message?: string }>
    install(): Promise<{ ok: boolean; message?: string }>
    onStatus(callback: (payload: UpdateStatusPayload) => void): () => void
  }

  interface InventoryNotificationsBridge {
    startWorker(payload: { baseUrl: string; token: string }): Promise<{ ok: boolean }>
    stopWorker(): Promise<{ ok: boolean }>
    checkNow(): Promise<{ ok: boolean }>
    onOpen(callback: () => void): () => void
  }

  interface Window {
    inventoryScanner?: InventoryScannerBridge
    inventoryPrinter?: InventoryPrinterBridge
    inventoryUpdates?: InventoryUpdatesBridge
    inventoryNotifications?: InventoryNotificationsBridge
  }
}
