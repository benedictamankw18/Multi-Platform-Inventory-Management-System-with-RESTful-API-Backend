/**
 * product.controller.js  (thin)
 *
 * Maps HTTP requests to product.service functions and handles responses/errors.
 */

const productService = require('../services/product.service');

const { describeError } = require('../utils/httpError');

function handleError(res, err) {
  console.error('[product.controller]', err);
  const { status, message } = describeError(err);
  return res.status(status).json({ message });
}

exports.createProduct = async (req, res) => {
  try {
    const branchId = req.body.branchId || req.body.branch_id || (req.user && (req.user.branch_id || req.user.branchId)) || null;
    const payload = branchId && !req.body.branch_id && !req.body.branchId
      ? { ...req.body, branch_id: branchId }
      : req.body;
    const created = await productService.createProduct(payload, req.user && req.user.sub);
    return res.status(201).json({ product: created });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.listProducts = async (req, res) => {
  try {
    const { q, categoryId, supplierId, isActive, includeInactive, page, limit } = req.body;
    // Accept both camelCase and snake_case branch keys; explicit value wins over the account fallback.
    const explicitBranchId = req.body.branchId || req.body.branch_id;
    const resolvedBranchId = explicitBranchId || (req.user && (req.user.branch_id || req.user.branchId)) || undefined;
    // Deactivated products are hidden by default; callers must opt in explicitly.
    const effectiveIsActive = includeInactive === true
      ? isActive
      : (isActive !== undefined ? isActive : true);
    const result = await productService.listProducts({ q, categoryId, supplierId, isActive: effectiveIsActive, page, limit, branch_id: resolvedBranchId });
    return res.status(200).json(result);
  } catch (err) {
    return handleError(res, err);
  }
};

exports.getProductById = async (req, res) => {
  try {
    const product = await productService.getProductById(req.params.productId);
    return res.status(200).json({ product });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const branchId = req.body.branchId || req.body.branch_id || (req.user && (req.user.branch_id || req.user.branchId)) || null;
    const payload = branchId && !req.body.branch_id && !req.body.branchId
      ? { ...req.body, branch_id: branchId }
      : req.body;
    const updated = await productService.updateProduct(req.params.productId, payload, req.user && req.user.sub);
    return res.status(200).json({ product: updated });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.deactivateProduct = async (req, res) => {
  try {
    const result = await productService.deactivateProduct(req.params.productId, req.user && req.user.sub);
    if (result.alreadyInState) {
      return res.status(200).json({ message: 'Product already deactivated.', product: result.product });
    }
    return res.status(200).json({ product: result.product });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.activateProduct = async (req, res) => {
  try {
    const result = await productService.activateProduct(req.params.productId, req.user && req.user.sub);
    if (result.alreadyInState) {
      return res.status(200).json({ message: 'Product already activated.', product: result.product });
    }
    return res.status(200).json({ product: result.product });
  } catch (err) {
    return handleError(res, err);
  }
};