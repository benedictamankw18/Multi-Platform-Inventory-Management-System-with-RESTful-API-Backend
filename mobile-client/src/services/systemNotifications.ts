import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import Constants from 'expo-constants'
import api from '@/services/api'

let configured = false

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'alerts'

export async function configureSystemNotifications() {
  if (configured) return
  configured = true

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL_ID, {
      name: 'Alerts',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
    })
  }
}

export async function ensureSystemNotificationPermission() {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') return await Notification.requestPermission()
      return Notification.permission
    }
    return 'unsupported' as const
  }

  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return 'granted' as const
  if (!current.canAskAgain) return current.status
  const requested = await Notifications.requestPermissionsAsync()
  return requested.granted ? ('granted' as const) : requested.status
}

export async function registerMobilePushToken() {
  if (Platform.OS === 'web') return null
  const perm = await ensureSystemNotificationPermission()
  if (perm !== 'granted') return null

  const projectId =
    (Constants as any)?.expoConfig?.extra?.eas?.projectId ||
    (Constants as any)?.easConfig?.projectId ||
    undefined

  const tokenResult = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined as any)
  const token = tokenResult?.data
  if (!token) return null

  await api.post('/notifications/push/register', {
    platform: 'mobile_expo',
    token,
  })

  return token
}

export async function unregisterMobilePushToken() {
  if (Platform.OS === 'web') return
  try {
    const projectId =
      (Constants as any)?.expoConfig?.extra?.eas?.projectId ||
      (Constants as any)?.easConfig?.projectId ||
      undefined
    const tokenResult = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined as any)
    const token = tokenResult?.data
    if (!token) return
    await api.post('/notifications/push/unregister', { platform: 'mobile_expo', token })
  } catch {
    // ignore
  }
}

export async function presentSystemNotification(title: string, body: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body })
    }
    return
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      sound: 'default',
      ...(Platform.OS === 'android' ? { channelId: ANDROID_NOTIFICATION_CHANNEL_ID } : {}),
    },
    trigger: null,
  })
}
