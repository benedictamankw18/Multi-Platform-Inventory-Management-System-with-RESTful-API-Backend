const pushTargetRepo = require('../repositories/pushTarget.repository');

let webpush = null;
function getWebPush() {
  if (webpush) return webpush;
  try {
    // eslint-disable-next-line global-require
    webpush = require('web-push');
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
    if (publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
    }
    return webpush;
  } catch (_e) {
    return null;
  }
}

async function sendExpoPush(messages) {
  if (!messages.length) return;
  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(messages),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Expo push failed: ${res.status} ${text}`);
  }
  return res.json().catch(() => null);
}

async function sendToTargets(targets, payload) {
  const expoMessages = [];
  const webTargets = [];

  for (const target of targets) {
    if (target.platform === 'mobile_expo' && target.token) {
      expoMessages.push({
        to: target.token,
        title: payload.title,
        body: payload.body,
        data: payload.data || {},
        sound: 'default',
        priority: 'high',
        channelId: 'alerts',
      });
    } else if (target.platform === 'web_push' && target.subscription) {
      webTargets.push(target);
    }
  }

  if (expoMessages.length) {
    try {
      const result = await sendExpoPush(expoMessages);
      const tickets = Array.isArray(result?.data) ? result.data : [];
      for (let i = 0; i < tickets.length; i += 1) {
        const ticket = tickets[i];
        const target = targets.filter((t) => t.platform === 'mobile_expo' && t.token)[i];
        if (!target) continue;
        if (ticket?.status === 'error' && (ticket?.details?.error === 'DeviceNotRegistered' || ticket?.details?.error === 'InvalidCredentials')) {
          await pushTargetRepo.deactivateById(target.id).catch(() => {});
        }
      }
    } catch (err) {
      console.error('Expo push send error:', err.message);
    }
  }

  const wp = getWebPush();
  if (wp && process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    for (const target of webTargets) {
      try {
        await wp.sendNotification(target.subscription, JSON.stringify(payload));
      } catch (err) {
        const status = err?.statusCode;
        if (status === 404 || status === 410) {
          await pushTargetRepo.deactivateById(target.id).catch(() => {});
        } else {
          console.error('Web push send error:', err.message);
        }
      }
    }
  }
}

async function sendPushToUsers(userIds, payload) {
  if (process.env.PUSH_ENABLED === 'false') return;
  const ids = Array.from(new Set((userIds || []).filter(Boolean)));
  if (!ids.length) return;
  const targets = await pushTargetRepo.listActiveTargetsForUsers(ids);
  if (!targets.length) return;
  await sendToTargets(targets, payload);
}

module.exports = {
  sendPushToUsers,
};
