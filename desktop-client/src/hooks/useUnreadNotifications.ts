import { useCallback, useEffect, useRef, useState } from 'react'
import { getMyNotifications } from '../services/api'

const REFRESH_MS = 60_000
const LIMIT = 50
const CHANGED_EVENT = 'notifications-changed'

type UnreadItem = { notification_id?: string; title?: string | null; message?: string | null }

function canUseSystemNotifications() {
  return typeof window !== 'undefined' && 'Notification' in window
}

function maybeShowSystemNotification(item: UnreadItem) {
  // Desktop main-process worker handles native notifications (including tray/background).
  if (window.inventoryNotifications) return
  if (!canUseSystemNotifications()) return
  if (Notification.permission !== 'granted') return
  const title = item.title?.trim() || 'New notification'
  const body = item.message?.trim() || 'You have a new notification.'
  try {
    const n = new Notification(title, { body })
    n.onclick = () => {
      window.focus()
      window.location.hash = '#/notifications'
      n.close()
    }
  } catch {
    // ignore notification errors
  }
}

export async function ensureNotificationPermission() {
  if (!canUseSystemNotifications()) return 'unsupported' as const
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

export function useUnreadNotifications() {
  const [unreadCount, setUnreadCount] = useState(0)
  const seenIdsRef = useRef<Set<string>>(new Set())
  const seededRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const res = await getMyNotifications({ isRead: 'false', limit: LIMIT })
      const arr = (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []) as UnreadItem[]
      setUnreadCount(arr.length)

      const ids = arr
        .map((n) => n.notification_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)

      if (!seededRef.current) {
        seenIdsRef.current = new Set(ids)
        seededRef.current = true
        return
      }

      for (const item of arr) {
        const id = item.notification_id
        if (!id || seenIdsRef.current.has(id)) continue
        seenIdsRef.current.add(id)
        maybeShowSystemNotification(item)
      }
    } catch {
      setUnreadCount(0)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const interval = setInterval(() => { void refresh() }, REFRESH_MS)
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh() }
    const onFocus = () => { void refresh() }
    const onChange = () => { void refresh() }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener(CHANGED_EVENT, onChange)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(CHANGED_EVENT, onChange)
    }
  }, [refresh])

  return { unreadCount, refresh }
}

export const notifyNotificationsChanged = () => {
  window.dispatchEvent(new Event(CHANGED_EVENT))
}
