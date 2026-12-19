const pushTargetRepo = require('../repositories/pushTarget.repository');
const AppError = require('../utils/AppError');

async function registerPushTarget({ userId, platform, token, subscription, deviceId, userAgent }) {
  if (platform === 'mobile_expo') {
    if (!token || typeof token !== 'string') throw new AppError('Expo push token is required.', { status: 400 });
    return pushTargetRepo.upsertExpoTarget({ userId, token, deviceId, userAgent });
  }
  if (platform === 'web_push') {
    if (!subscription || typeof subscription !== 'object' || !subscription.endpoint) {
      throw new AppError('A valid web push subscription is required.', { status: 400 });
    }
    return pushTargetRepo.upsertWebPushTarget({ userId, subscription, deviceId, userAgent });
  }
  throw new AppError('Unsupported push platform.', { status: 400 });
}

async function unregisterPushTarget({ userId, platform, token, endpoint }) {
  if (platform === 'mobile_expo') {
    if (!token) throw new AppError('Expo push token is required.', { status: 400 });
    return pushTargetRepo.deactivateByToken({ userId, token });
  }
  if (platform === 'web_push') {
    if (!endpoint) throw new AppError('Web push endpoint is required.', { status: 400 });
    return pushTargetRepo.deactivateByEndpoint({ userId, endpoint });
  }
  throw new AppError('Unsupported push platform.', { status: 400 });
}

function getWebPushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

module.exports = { registerPushTarget, unregisterPushTarget, getWebPushPublicKey };
