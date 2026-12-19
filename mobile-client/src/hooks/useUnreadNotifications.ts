import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { getMyNotifications } from '@/services/api'
import {
  configureSystemNotifications,
  ensureSystemNotificationPermission,
  presentSystemNotification,
  registerMobilePushToken,
} from '@/services/systemNotifications'

const REFRESH_MS = 60_000
const LIMIT = 50

type UnreadItem = { notification_id?: string; title?: string | null; message?: string | null }

export function useUnreadNotifications(enabled = true) {
  const [unreadCount, setUnreadCount] = useState(0)
  const seenIdsRef = useRef<Set<string>>(new Set())
  const seededRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const res = await getMyNotifications({ isRead: 'false', limit: LIMIT })
      const arr = (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? (res as unknown as UnreadItem[]) : []) as UnreadItem[]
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
        const title = item.title?.trim() || 'New notification'
        const body = item.message?.trim() || 'You have a new notification.'
        await presentSystemNotification(title, body)
      }
    } catch {
      // keep current count on transient errors
    }
  }, [])

  useEffect(() => {
    if (!enabled) return

    void (async () => {
      await configureSystemNotifications()
      await ensureSystemNotificationPermission()
      await registerMobilePushToken().catch(() => {})
      await refresh()
    })()

    const interval = setInterval(() => { void refresh() }, REFRESH_MS)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh()
    })

    return () => {
      clearInterval(interval)
      sub.remove()
    }
  }, [refresh, enabled])

  return { unreadCount, refresh }
}
