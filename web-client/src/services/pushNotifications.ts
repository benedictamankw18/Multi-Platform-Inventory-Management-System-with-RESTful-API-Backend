import api from './api'

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)))
}

export async function registerWebPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { ok: false as const, reason: 'unsupported' as const }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false as const, reason: permission }

  const reg = await navigator.serviceWorker.register('/sw.js')
  const keyRes = await api.get('/notifications/push/public-key')
  const publicKey = keyRes?.data?.data?.publicKey
  if (!publicKey) return { ok: false as const, reason: 'missing-public-key' as const }

  const existing = await reg.pushManager.getSubscription()
  const sub = existing || await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  })

  await api.post('/notifications/push/register', { platform: 'web_push', subscription: sub.toJSON() })
  return { ok: true as const }
}
