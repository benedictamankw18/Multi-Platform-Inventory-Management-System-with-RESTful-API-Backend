import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useFocusEffect } from 'expo-router'
import * as api from '@/services/api'
import type { NotificationItem } from '@/services/api'
import { colors, fontSize, radius, spacing } from '@/theme/theme'

const PAGE_SIZE = 25

const PRIORITY_COLORS: Record<string, string> = {
  LOW: '#64748b',
  NORMAL: '#3b82f6',
  HIGH: '#f97316',
  URGENT: '#ef4444',
}

const TYPE_COLORS: Record<string, string> = {
  INFO: '#3b82f6',
  WARNING: '#f97316',
  ERROR: '#ef4444',
  SUCCESS: '#16a34a',
  LOW_STOCK: '#ef4444',
  TRANSFER_REQUEST: '#8b5cf6',
}

function relativeTime(dateStr: string | null): string {
  if (!dateStr) return ''
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days}d ago`
  return new Date(dateStr).toLocaleDateString()
}

export default function NotificationsScreen() {
  const [items, setItems] = useState<NotificationItem[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewFilter, setViewFilter] = useState<'all' | 'unread' | 'read'>('all')
  const [actionId, setActionId] = useState<string | null>(null)

  const hasMore = items.length >= page * PAGE_SIZE

  const fetchPage = useCallback(async (targetPage: number, filter: 'all' | 'unread' | 'read') => {
    const params: Record<string, unknown> = { page: targetPage, limit: PAGE_SIZE }
    if (filter === 'unread') params.isRead = 'false'
    if (filter === 'read') params.isRead = 'true'
    const res = await api.getMyNotifications(params)
    const arr = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? (res as unknown as NotificationItem[]) : []
    return arr
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const arr = await fetchPage(1, viewFilter)
      setItems(arr)
      setPage(1)
      setError(null)
    } catch {
      setItems([])
      setError('Failed to load notifications.')
    } finally {
      setLoading(false)
    }
  }, [fetchPage, viewFilter])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const arr = await fetchPage(1, viewFilter)
      setItems(arr)
      setPage(1)
      setError(null)
    } catch {
      setError('Failed to refresh notifications.')
    } finally {
      setRefreshing(false)
    }
  }, [fetchPage, viewFilter])

  const loadMore = useCallback(async () => {
    if (loadingMore || loading || !hasMore) return
    setLoadingMore(true)
    try {
      const nextPage = page + 1
      const arr = await fetchPage(nextPage, viewFilter)
      setItems((prev) => [...prev, ...arr])
      setPage(nextPage)
    } catch {
      setError('Failed to load more notifications.')
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, loading, hasMore, page, fetchPage, viewFilter])

  async function handleMarkRead(id: string) {
    if (actionId) return
    setActionId(id)
    try {
      await api.markNotificationRead(id)
      setItems((prev) => prev.map((n) => (n.notification_id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n)))
    } catch {
      Alert.alert('Error', 'Failed to mark notification as read.')
    } finally {
      setActionId(null)
    }
  }

  async function handleDelete(id: string) {
    if (actionId) return
    setActionId(id)
    try {
      await api.deleteNotification(id)
      setItems((prev) => prev.filter((n) => n.notification_id !== id))
    } catch {
      Alert.alert('Error', 'Failed to delete notification.')
    } finally {
      setActionId(null)
    }
  }

  function confirmDelete(id: string) {
    Alert.alert('Delete notification', 'Delete this notification?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void handleDelete(id) } },
    ])
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.filterRow}>
          {(['all', 'unread', 'read'] as const).map((f) => {
            const active = viewFilter === f
            const label = f === 'all' ? 'All' : f === 'unread' ? 'Unread' : 'Read'
            return (
              <Pressable
                key={f}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => { setViewFilter(f); setPage(1) }}
                disabled={loading}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
              </Pressable>
            )
          })}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      {loading ? (
        <ActivityIndicator style={styles.loader} color={colors.primary} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.notification_id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={<Text style={styles.empty}>No notifications found.</Text>}
          ListFooterComponent={
            hasMore ? (
              <Pressable style={[styles.loadMore, loadingMore && styles.loadMoreDisabled]} onPress={loadMore} disabled={loadingMore}>
                {loadingMore ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.loadMoreText}>Load more</Text>}
              </Pressable>
            ) : items.length > 0 ? (
              <Text style={styles.footerNote}>{items.length} notification{items.length === 1 ? '' : 's'}</Text>
            ) : null
          }
          renderItem={({ item }) => {
            const busy = actionId === item.notification_id
            const typeColor = TYPE_COLORS[item.notification_type ?? ''] ?? colors.primary
            const priorityColor = PRIORITY_COLORS[item.priority ?? ''] ?? colors.textMuted
            return (
              <View style={[styles.card, !item.is_read && styles.cardUnread]}>
                <View style={styles.cardTop}>
                  <View style={styles.badges}>
                    {item.notification_type ? (
                      <View style={[styles.badge, { backgroundColor: typeColor + '1A' }]}>
                        <Text style={[styles.badgeText, { color: typeColor }]}>{item.notification_type}</Text>
                      </View>
                    ) : null}
                    {item.priority ? (
                      <Text style={[styles.priority, { color: priorityColor }]}>{item.priority}</Text>
                    ) : null}
                    {!item.is_read ? <View style={styles.unreadDot} /> : null}
                  </View>
                  <Text style={styles.time}>{relativeTime(item.created_at)}</Text>
                </View>
                <Text style={styles.title}>{item.title || 'Notification'}</Text>
                {item.message ? <Text style={styles.message}>{item.message}</Text> : null}
                <View style={styles.actions}>
                  {!item.is_read ? (
                    <Pressable
                      style={[styles.actionBtn, busy && styles.actionBtnDisabled]}
                      onPress={() => { void handleMarkRead(item.notification_id) }}
                      disabled={busy}
                    >
                      {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={styles.actionText}>Mark read</Text>}
                    </Pressable>
                  ) : (
                    <Text style={styles.readLabel}>Read</Text>
                  )}
                  <Pressable
                    style={[styles.actionBtn, styles.deleteBtn, busy && styles.actionBtnDisabled]}
                    onPress={() => confirmDelete(item.notification_id)}
                    disabled={busy}
                  >
                    <Text style={styles.deleteText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            )
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.md, gap: spacing.sm },
  filterRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: fontSize.sm, color: colors.text },
  chipTextActive: { color: colors.surface, fontWeight: '600' },
  error: { color: colors.danger, fontSize: fontSize.sm },
  loader: { marginTop: spacing.xl },
  listContent: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  cardUnread: { borderColor: colors.primary + '55' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, alignItems: 'flex-start' },
  badges: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap', flex: 1 },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.sm },
  badgeText: { fontSize: 11, fontWeight: '700' },
  priority: { fontSize: 11, fontWeight: '600' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  time: { fontSize: 12, color: colors.textMuted },
  title: { fontSize: fontSize.md, fontWeight: '700', color: colors.text, marginTop: spacing.sm },
  message: { fontSize: fontSize.sm, color: colors.textMuted, marginTop: spacing.xs, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, alignItems: 'center' },
  actionBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    minWidth: 90,
    alignItems: 'center',
  },
  actionBtnDisabled: { opacity: 0.6 },
  actionText: { fontSize: fontSize.sm, color: colors.primary, fontWeight: '600' },
  readLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  deleteBtn: { borderColor: colors.danger },
  deleteText: { fontSize: fontSize.sm, color: colors.danger, fontWeight: '600' },
  loadMore: {
    marginTop: spacing.sm,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
  },
  loadMoreDisabled: { opacity: 0.6 },
  loadMoreText: { fontSize: fontSize.sm, color: colors.primary, fontWeight: '600' },
  footerNote: { textAlign: 'center', color: colors.textMuted, fontSize: fontSize.sm, marginTop: spacing.md },
})
