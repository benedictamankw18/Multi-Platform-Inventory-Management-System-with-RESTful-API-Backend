const db = require('../config/db');

async function upsertExpoTarget({ userId, token, deviceId = null, userAgent = null }) {
  const q = `
    INSERT INTO notification_push_targets (user_id, platform, token, device_id, user_agent, is_active, last_seen_at, updated_at)
    VALUES ($1, 'mobile_expo', $2, $3, $4, true, now(), now())
    ON CONFLICT (platform, token) WHERE platform = 'mobile_expo' AND token IS NOT NULL
    DO UPDATE SET
      user_id = EXCLUDED.user_id,
      device_id = COALESCE(EXCLUDED.device_id, notification_push_targets.device_id),
      user_agent = COALESCE(EXCLUDED.user_agent, notification_push_targets.user_agent),
      is_active = true,
      last_seen_at = now(),
      updated_at = now()
    RETURNING *`;
  const { rows } = await db.query(q, [userId, token, deviceId, userAgent]);
  return rows[0] || null;
}

async function upsertWebPushTarget({ userId, subscription, deviceId = null, userAgent = null }) {
  const endpoint = subscription?.endpoint;
  if (!endpoint) return null;
  const existing = await db.query(
    `SELECT id FROM notification_push_targets WHERE platform = 'web_push' AND subscription->>'endpoint' = $1 LIMIT 1`,
    [endpoint],
  );
  if (existing.rows[0]) {
    const { rows } = await db.query(
      `UPDATE notification_push_targets
       SET user_id = $1, subscription = $2, device_id = COALESCE($3, device_id), user_agent = COALESCE($4, user_agent),
           is_active = true, last_seen_at = now(), updated_at = now()
       WHERE id = $5
       RETURNING *`,
      [userId, subscription, deviceId, userAgent, existing.rows[0].id],
    );
    return rows[0] || null;
  }
  const { rows } = await db.query(
    `INSERT INTO notification_push_targets (user_id, platform, subscription, device_id, user_agent, is_active, last_seen_at, updated_at)
     VALUES ($1, 'web_push', $2, $3, $4, true, now(), now())
     RETURNING *`,
    [userId, subscription, deviceId, userAgent],
  );
  return rows[0] || null;
}

async function deactivateByToken({ userId, token }) {
  const { rows } = await db.query(
    `UPDATE notification_push_targets SET is_active = false, updated_at = now()
     WHERE user_id = $1 AND platform = 'mobile_expo' AND token = $2
     RETURNING *`,
    [userId, token],
  );
  return rows[0] || null;
}

async function deactivateByEndpoint({ userId, endpoint }) {
  const { rows } = await db.query(
    `UPDATE notification_push_targets SET is_active = false, updated_at = now()
     WHERE user_id = $1 AND platform = 'web_push' AND subscription->>'endpoint' = $2
     RETURNING *`,
    [userId, endpoint],
  );
  return rows[0] || null;
}

async function listActiveTargetsForUsers(userIds = []) {
  if (!Array.isArray(userIds) || userIds.length === 0) return [];
  const { rows } = await db.query(
    `SELECT * FROM notification_push_targets
     WHERE is_active = true AND user_id = ANY($1::uuid[])`,
    [userIds],
  );
  return rows;
}

async function deactivateById(id) {
  await db.query(`UPDATE notification_push_targets SET is_active = false, updated_at = now() WHERE id = $1`, [id]);
}

module.exports = {
  upsertExpoTarget,
  upsertWebPushTarget,
  deactivateByToken,
  deactivateByEndpoint,
  listActiveTargetsForUsers,
  deactivateById,
};
