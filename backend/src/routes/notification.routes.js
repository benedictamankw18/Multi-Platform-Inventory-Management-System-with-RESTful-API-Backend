const express = require('express');
const router = express.Router();

const notificationController = require('../controllers/notification.controller');
const pushTargetController = require('../controllers/pushTarget.controller');
const authenticate = require('../middleware/auth.middleware');
const checkPermission = require('../middleware/permission.middleware');
const validate = require('../middleware/validation.middleware');
const idempotency = require('../middleware/idempotency.middleware');
const { createNotificationValidation, notificationIdValidation, listNotificationsValidation } = require('../validations/notification.validation');

router.get('/', authenticate, listNotificationsValidation, validate, notificationController.listNotifications);
router.get('/me', authenticate, listNotificationsValidation, validate, notificationController.listNotifications);
router.post('/', authenticate, checkPermission('MANAGE_NOTIFICATIONS'), createNotificationValidation, validate, idempotency('notifications'), notificationController.createNotification);
router.post('/push/register', authenticate, pushTargetController.registerPushTarget);
router.post('/push/unregister', authenticate, pushTargetController.unregisterPushTarget);
router.get('/push/public-key', authenticate, pushTargetController.getWebPushPublicKey);
router.patch('/:notificationId/read', authenticate, notificationIdValidation, validate, notificationController.markAsRead);
router.delete('/:notificationId', authenticate, notificationIdValidation, validate, notificationController.deleteNotification);
router.get('/:notificationId', authenticate, notificationIdValidation, validate, notificationController.getNotificationById);
router.patch('/:notificationId', authenticate, notificationIdValidation, validate, notificationController.updateNotification);

module.exports = router;
