const { body, query } = require('express-validator');

const createPriceHistoryValidation = [
  body('product_id').isUUID().withMessage('product_id is required and must be a UUID'),
  body('price').isFloat({ gt: 0 }).withMessage('price must be a positive number'),
  body('effective_date').optional().isISO8601().withMessage('effective_date must be an ISO date'),
  body('branch_id').optional().isUUID().withMessage('branch_id must be a UUID'),
];

const listPriceHistoryValidation = [
  query('product_id').optional().isUUID().withMessage('product_id must be a UUID'),
  query('branch_id').optional().isUUID().withMessage('branch_id must be a UUID'),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 10000 }),
];

module.exports = {
  createPriceHistoryValidation,
  listPriceHistoryValidation,
};
