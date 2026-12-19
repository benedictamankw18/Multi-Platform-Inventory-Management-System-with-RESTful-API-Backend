const { v4: uuidv4 } = require('uuid');
const notificationRepo = require('../repositories/notification.repository');
const auditRepo = require('../repositories/audit.repository');
const userRepo = require('../repositories/user.repository');
const queueService = require('./queue.service');
const pushService = require('./push.service');
const AppError = require('../utils/AppError');

async function createNotification({ user_id, title, body, message, branch_id, priority, type, data, createdBy, recipients, target = 'USERS', expires_at, channels = ['in_app'] }) {
  const id = uuidv4();
  const userId = user_id || (createdBy && createdBy) || null;

  // Resolve the recipient list based on the targeting mode.
  let recipientIds = Array.isArray(recipients) ? recipients : [];
  if (target === 'ALL') {
    recipientIds = await notificationRepo.findActiveUserIds();
  } else if (target === 'BRANCH') {
    if (!branch_id) throw new AppError('branch_id is required to notify everyone in a branch.', { status: 400 });
    recipientIds = await notificationRepo.findActiveUserIdsAtBranch(branch_id);
  }
  if (!recipientIds.length) {
    throw new AppError('No eligible recipients found for this notification.', { status: 400 });
  }

  const payloadData = data || null;
  const created = await notificationRepo.createNotification(
            { id, user_id: userId, branch_id: branch_id, title: title || null, message: message || null, expires_at: expires_at || null,
              notification_type: type || null, priority: priority || null, data: payloadData ? JSON.stringify(payloadData) : null, recipients: recipientIds,
              is_read: false, created_by: createdBy });
  try {
    await auditRepo.writeLog(createdBy, 'create_notification', 'NOTIFICATION', id, { user_id, title, target });
  } catch (e) {
    console.error('audit error', e.message);
  }

  if (channels.includes('email') || channels.includes('sms')) {
    const users = await Promise.all(
      recipientIds.map((id) => userRepo.findUserById(id).catch(() => null))
    );
    const valid = users.filter(Boolean);
    const subject = title || 'Notification';
    const text = message || '';
    for (const user of valid) {
      if (channels.includes('email') && user.email) {
        queueService.enqueueMessage('email', {
          to: user.email,
          subject,
          text,
          html: text ? `<p>${text.replace(/\n/g, '<br>')}</p>` : undefined,
        }).catch((e) => console.error('email enqueue error', e && e.message));
      }
      if (channels.includes('sms') && user.phone) {
        queueService.enqueueMessage('sms', {
          to: user.phone,
          message: text,
        }).catch((e) => console.error('sms enqueue error', e && e.message));
      }
    }
  }

  const shouldPush = channels.includes('push') || channels.includes('in_app') || channels.length === 0;
  if (shouldPush) {
    pushService.sendPushToUsers(recipientIds, {
      title: title || 'Notification',
      body: message || '',
      data: {
        notificationId: created.notification_id,
        type: type || null,
        branchId: branch_id || null,
        url: '/notifications',
      },
    }).catch((e) => console.error('push send error', e && e.message));
  }

  return created;
}

async function listNotifications(query) {
  const { userId, isRead, branchId, type, page = 1, limit = 50 } = query || {};
  const offset = (page - 1) * limit;
  return notificationRepo.listNotifications({ userId, isRead, branchId, notificationType: type, limit, offset });
}

async function getNotificationById(id) {
  return notificationRepo.getNotificationById(id);
}

async function markAsRead(id, performedBy) {
  const updated = await notificationRepo.markAsRead(id, performedBy);
  try {
    await auditRepo.writeLog(performedBy, 'mark_notification_read', 'NOTIFICATION', id);
  } catch (e) {
    console.error('audit error', e.message);
  }
  return updated;
}

async function updateNotification(id, patch, performedBy) {
  const updated = await notificationRepo.updateNotification(id, patch);
  try {
    await auditRepo.writeLog(performedBy, 'update_notification', 'NOTIFICATION', id, patch);
  } catch (e) {
    console.error('audit error', e.message);
  }
  return updated;
}

async function deleteNotification(id, performedBy) {
  const deleted = await notificationRepo.deleteNotification(id);
  try {
    await auditRepo.writeLog(performedBy, 'delete_notification', 'NOTIFICATION', id);
  } catch (e) {
    console.error('audit error', e.message);
  }
  return deleted;
}

async function createLowStockNotification({ product, branch, newQuantity, performedBy, threshold }) {
  const recent = await notificationRepo.findRecentLowStock(branch.branch_id, product.product_name, 24);
  if (recent) return null;

  const recipients = await notificationRepo.findUsersWithPermissionAtBranch(
    ['MANAGE_INVENTORY', 'MANAGE_SETTINGS'],
    branch.branch_id
  );
  if (!recipients.length) return null;

  const title = 'Low Stock Alert';
  const label = threshold !== undefined ? 'threshold' : 'minimum';
  const value = threshold !== undefined ? threshold : product.minimum_stock;
  const message = `"${product.product_name}" is running low at ${branch.branch_name}. Current stock: ${newQuantity}, ${label}: ${value}.`;

  return createNotification({
    title,
    message,
    branch_id: branch.branch_id,
    type: 'LOW_STOCK',
    priority: 'HIGH',
    // notifications.user_id is NOT NULL — fall back to the first recipient when
    // no actor is available (scheduled scan / system-triggered paths).
    createdBy: performedBy || recipients[0] || null,
    recipients,
  });
}

async function scanLowStock() {
  const candidates = await notificationRepo.listLowStockCandidates();
  let created = 0;
  for (const c of candidates) {
    try {
      const threshold = Number(c.reorder_level) > 0 ? Number(c.reorder_level) : Number(c.minimum_stock || 0);
      const result = await createLowStockNotification({
        product: { product_id: c.product_id, product_name: c.product_name, minimum_stock: c.minimum_stock },
        branch: { branch_id: c.branch_id, branch_name: c.branch_name },
        newQuantity: Number(c.quantity_on_hand),
        performedBy: null,
        threshold: threshold > 0 ? threshold : undefined,
      });
      if (result) created++;
    } catch (e) {
      console.error('low-stock scan error', e && e.message);
    }
  }
  return { scanned: candidates.length, created };
}

async function createSyncFailureNotification({ entity, errorMessage, performedBy }) {
  const recent = await notificationRepo.findRecentSyncFailure(entity, 1);
  if (recent) return null;

  const recipients = await notificationRepo.findUsersWithPermission(['MANAGE_SYNC']);
  if (!recipients.length) return null;

  const title = 'Sync Failure';
  const message = `Failed to sync "${entity}": ${errorMessage}`;

  return createNotification({
    title,
    message,
    type: 'SYNC_FAILURE',
    priority: 'HIGH',
    createdBy: performedBy || recipients[0] || null,
    recipients,
  });
}

/**
 * Create a branch-scoped expiry alert for one (branch, product) group or return
 * null when a like alert was created within the dedup window (default 24h) or
 * no user is eligible to receive it.
 */
async function createExpiryAlertNotification({
  product,
  branch,
  quantity,
  earliestExpiry,
  batchNumbers,
  performedBy,
}) {
  const recent = await notificationRepo.findRecentExpiryAlert(branch.branch_id, product.product_name, 24);
  if (recent) return null;

  const recipients = await notificationRepo.findUsersWithPermissionAtBranch(
    ['MANAGE_INVENTORY', 'MANAGE_SETTINGS'],
    branch.branch_id
  );
  if (!recipients.length) return null;

  const title = 'Expiry Alert';
  const message =
    `"${product.product_name}" at ${branch.branch_name} has ${quantity} unit${quantity === 1 ? '' : 's'} ` +
    `in expiring stock (earliest expiry: ${earliestExpiry}, lots: ${batchNumbers}).`;

  return createNotification({
    title,
    message,
    branch_id: branch.branch_id,
    type: 'EXPIRY_ALERT',
    priority: 'HIGH',
    // notifications.user_id is NOT NULL — fall back to the first recipient when
    // no actor is available (scheduled scan / system-triggered paths).
    createdBy: performedBy || recipients[0] || null,
    recipients,
  });
}

/**
 * Daily scan for stock that is or is about to expire. Walks the candidate list
 * produced by the repository; 24h per-product dedup prevents notification spam.
 */
async function scanExpiry({ withinDays = Number(process.env.EXPIRY_ALERT_WINDOW_DAYS || 7) || 7 } = {}) {
  const candidates = await notificationRepo.listExpiryCandidates({ withinDays });
  let created = 0;
  for (const c of candidates) {
    try {
      const result = await createExpiryAlertNotification({
        product: { product_id: c.product_id, product_name: c.product_name },
        branch: { branch_id: c.branch_id, branch_name: c.branch_name },
        quantity: Number(c.quantity),
        earliestExpiry: c.earliest_expiry,
        batchNumbers: c.batch_numbers,
        performedBy: null,
      });
      if (result) created++;
    } catch (e) {
      console.error('expiry scan error', e && e.message);
    }
  }
  return { scanned: candidates.length, created };
}

module.exports = {
  createNotification,
  listNotifications,
  getNotificationById,
  markAsRead,
  updateNotification,
  deleteNotification,
  createLowStockNotification,
  scanLowStock,
  createExpiryAlertNotification,
  scanExpiry,
  createSyncFailureNotification,
};
