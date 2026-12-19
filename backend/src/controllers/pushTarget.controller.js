const pushTargetService = require('../services/pushTarget.service');

async function registerPushTarget(req, res, next) {
  try {
    const data = await pushTargetService.registerPushTarget({
      userId: req.user.sub,
      platform: req.body.platform,
      token: req.body.token,
      subscription: req.body.subscription,
      deviceId: req.body.deviceId || null,
      userAgent: req.headers['user-agent'] || null,
    });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

async function unregisterPushTarget(req, res, next) {
  try {
    const data = await pushTargetService.unregisterPushTarget({
      userId: req.user.sub,
      platform: req.body.platform,
      token: req.body.token,
      endpoint: req.body.endpoint,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

async function getWebPushPublicKey(req, res, next) {
  try {
    res.json({ data: { publicKey: pushTargetService.getWebPushPublicKey() } });
  } catch (err) {
    next(err);
  }
}

module.exports = { registerPushTarget, unregisterPushTarget, getWebPushPublicKey };
