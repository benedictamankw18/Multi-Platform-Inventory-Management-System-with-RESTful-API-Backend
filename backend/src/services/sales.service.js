const { v4: uuidv4 } = require('uuid');

const pool = require('../config/db');
const salesRepo = require('../repositories/sales.repository');
const auditRepo = require('../repositories/audit.repository');
const branchRepo = require('../repositories/branch.repository');
const AppError = require('../utils/AppError');
const cache = require('../utils/cache.utils');
const notificationService = require('./notification.service');
const productBatchService = require('./productBatch.service');
const productBatchRepo = require('../repositories/productBatch.repository');

const PAYMENT_METHODS = new Set(['CASH', 'CARD', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CREDIT']);

function asNumber(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  return Number(value);
}

const MONEY_MAX = 9999999999.99;

function assertMoneyRange(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new AppError(`${field} must be a finite number.`, { status: 400 });
  }
  if (n < 0 || Math.abs(n) > MONEY_MAX) {
    throw new AppError(`${field} ${n} is out of range (min 0, max ${MONEY_MAX}).`, { status: 400 });
  }
}

function getActorId(actor) {
  return actor && (actor.sub || actor.id || actor.user_id);
}

function normalizePayments(payload) {
  if (Array.isArray(payload.payments)) return payload.payments;
  if (payload.payment) return [payload.payment];
  if (payload.payment_amount !== undefined || payload.payment_method !== undefined) {
    return [{
      amount: payload.payment_amount,
      payment_method: payload.payment_method,
      reference_number: payload.payment_reference,
      notes: payload.payment_notes,
    }];
  }
  return [];
}

async function getProduct(productId, client) {
  const { rows } = await client.query(
    'SELECT product_id, product_name, base_uom_id, cost_price, minimum_stock, expiry_required FROM products WHERE product_id = $1 LIMIT 1',
    [productId]
  );
  return rows[0];
}

async function insertPayment(saleId, payment, actorId, client) {
  const paymentMethod = payment.payment_method || 'CASH';
  if (!PAYMENT_METHODS.has(paymentMethod)) {
    throw new AppError('Invalid payment_method.', { status: 400 });
  }

  const { rows } = await client.query(
    `INSERT INTO payments (
      payment_id, sale_id, payment_method, amount, reference_number, received_by, payment_status, notes
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING *`,
    [
      uuidv4(),
      saleId,
      paymentMethod,
      asNumber(payment.amount),
      payment.reference_number || null,
      actorId || null,
      payment.payment_status || 'SUCCESS',
      payment.notes || null,
    ]
  );
  return rows[0];
}

async function createSale(payload, actor = null) {
  const client = await pool.connect();
  const actorId = getActorId(actor);
  const branchId = payload.branch_id || (actor && actor.branchId);
  const saleId = uuidv4();
  const items = payload.items || [];
  const payments = normalizePayments(payload);

  for (const payment of payments) {
    assertMoneyRange(asNumber(payment.amount), 'payment amount');
  }

  if (!branchId) {
    throw new AppError('branch_id is required.', { status: 400 });
  }

  const isOfflineTolerant = payload.created_offline === true;

  if (payload.local_transaction_id) {
    const { rows: existingRows } = await client.query(
      'SELECT * FROM sales WHERE local_transaction_id = $1 LIMIT 1',
      [payload.local_transaction_id]
    );
    if (existingRows.length) {
      return { ...existingRows[0], items: [], payments: [] };
    }
  }

  try {
    await client.query('BEGIN');

    const preparedItems = [];
    const lowStockCandidates = [];
    let subtotal = 0;
    let itemDiscountTotal = 0;
    let itemTaxTotal = 0;

    for (const item of items) {
      const product = await getProduct(item.product_id, client);
      if (!product) throw new AppError(`Product not found: ${item.product_id}`, { status: 404 });

      const quantity = asNumber(item.quantity);
      const unitPrice = asNumber(item.unit_price);
      const lineDiscount = asNumber(item.line_discount);
      const taxAmount = asNumber(item.tax_amount);
      const gross = quantity * unitPrice;
      const lineTotal = gross - lineDiscount + taxAmount;
      let costPrice = item.cost_price !== undefined ? asNumber(item.cost_price) : product.cost_price;

      assertMoneyRange(quantity, 'item quantity');
      assertMoneyRange(unitPrice, 'item unit_price');
      assertMoneyRange(lineDiscount, 'item line_discount');
      assertMoneyRange(taxAmount, 'item tax_amount');
      assertMoneyRange(costPrice, 'item cost_price');

      const inventoryResult = isOfflineTolerant
        ? await client.query(
            `UPDATE product_branch_inventory
             SET quantity_on_hand = GREATEST(COALESCE(quantity_on_hand, 0) - $1, 0),
                 available_quantity = GREATEST(COALESCE(available_quantity, quantity_on_hand) - $1, 0),
                 last_updated = now(),
                 updated_at = now()
             WHERE product_id = $2
               AND branch_id = $3
             RETURNING *`,
            [quantity, item.product_id, branchId]
          )
        : await client.query(
            `UPDATE product_branch_inventory
             SET quantity_on_hand = quantity_on_hand - $1,
                 available_quantity = GREATEST(COALESCE(available_quantity, quantity_on_hand) - $1, 0),
                 last_updated = now(),
                 updated_at = now()
             WHERE product_id = $2
               AND branch_id = $3
               AND quantity_on_hand >= $1
             RETURNING *`,
            [quantity, item.product_id, branchId]
          );

      if (!inventoryResult.rows.length && !isOfflineTolerant) {
        throw new AppError(`Insufficient stock for "${product.product_name}".`, { status: 409 });
      }

      // Sale-driven decrement can push a product to/below its reorder level —
      // capture candidates so a LOW_STOCK notification fires (dedup handled
      // inside the notification service).
      const invRow = inventoryResult.rows && inventoryResult.rows[0];
      if (invRow) {
        const lowStockThreshold = Number(invRow.reorder_level) > 0
          ? Number(invRow.reorder_level)
          : Number(product.minimum_stock || 0);
        if (lowStockThreshold > 0 && Number(invRow.quantity_on_hand) <= lowStockThreshold) {
          lowStockCandidates.push({
            product,
            branchId,
            newQuantity: Number(invRow.quantity_on_hand),
            threshold: lowStockThreshold,
          });
        }
      }

      // Batch ledger for every product. A sale item that names a lot
      // (batch_number) is a strict manual override; otherwise FEFO picks the
      // earliest-expiring lots first, then no-expiry lots. The line's cost
      // becomes the weighted average of the allocated lots because a single
      // sale_items.cost_price cannot represent a multi-lot line.
      let allocations = null;
      if (product) {
        let overrideBatchId = null;
        if (item.batch_number) {
          const manualBatch = await productBatchRepo.findActiveBatch(
            item.product_id, branchId, item.batch_number, item.expiry_date || null, client,
          );
          if (!manualBatch) {
            throw new AppError(`Batch "${item.batch_number}" not found for this product and branch.`, {
              status: 404,
              code: 'BATCH_NOT_FOUND',
            });
          }
          overrideBatchId = manualBatch.batch_id;
        }
        allocations = await productBatchService.allocateFefo(client, {
          product,
          branch_id: branchId,
          quantity,
          batch_id: overrideBatchId,
        });
        if (allocations.length) {
          costPrice = allocations.reduce(
            (sum, a) => sum + Number(a.cost_price || 0) * Number(a.quantity), 0,
          ) / quantity;
        }
      }

      preparedItems.push({
        sale_item_id: uuidv4(),
        product_id: item.product_id,
        product_name: product.product_name,
        uom_id: item.uom_id || product.base_uom_id,
        quantity,
        unit_price: unitPrice,
        line_discount: lineDiscount,
        line_total: lineTotal,
        cost_price: costPrice,
        tax_amount: taxAmount,
        batch_number: item.batch_number || null,
        expiry_date: item.expiry_date || null,
        allocations,
      });

      subtotal += gross;
      itemDiscountTotal += lineDiscount;
      itemTaxTotal += taxAmount;
    }

    const discountAmount = payload.discount_amount !== undefined ? asNumber(payload.discount_amount) : itemDiscountTotal;
    const taxAmount = payload.tax_amount !== undefined ? asNumber(payload.tax_amount) : itemTaxTotal;
    const totalAmount = payload.total_amount !== undefined
      ? asNumber(payload.total_amount)
      : subtotal - discountAmount + taxAmount;
    const paidFromPayments = payments.reduce((sum, payment) => sum + asNumber(payment.amount), 0);
    const amountPaid = payload.amount_paid !== undefined ? asNumber(payload.amount_paid) : paidFromPayments;
    const balanceDue = amountPaid - totalAmount;
    const paymentStatus = payload.payment_status || (balanceDue === 0 || amountPaid >= totalAmount ? 'PAID' : amountPaid > 0 && balanceDue > 0 ? 'PARTIAL' : 'UNPAID');
    const status = payload.status || (balanceDue >= 0 ? 'COMPLETED' : 'PARTIALLY_PAID');

    assertMoneyRange(subtotal, 'subtotal');
    assertMoneyRange(discountAmount, 'discount_amount');
    assertMoneyRange(taxAmount, 'tax_amount');
    assertMoneyRange(totalAmount, 'total_amount');
    assertMoneyRange(amountPaid, 'amount_paid');
    // assertMoneyRange(balanceDue, 'balance_due');

    let saleRows;
    try {
      const insertResult = await client.query(
        `INSERT INTO sales (
          sale_id, branch_id, customer_id, cashier_id, sale_type, sale_date, subtotal,
          discount_amount, tax_amount, total_amount, amount_paid, balance_due, status,
          local_transaction_id, synced, invoice_number, cashier_name, customer_name,
          remarks, device_id, payment_status, due_date, created_offline
        ) VALUES ($1,$2,$3,$4,$5,COALESCE($6, now()),$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
        RETURNING *`,
        [
          saleId,
          branchId,
          payload.customer_id || null,
          payload.cashier_id || actorId || null,
          payload.sale_type || 'RETAIL',
          payload.sale_date || null,
          subtotal,
          discountAmount,
          taxAmount,
          totalAmount,
          amountPaid,
          balanceDue,
          status,
          payload.local_transaction_id || null,
          payload.synced !== undefined ? payload.synced : true,
          payload.invoice_number || `INV-${Date.now()}`,
          payload.cashier_name || null,
          payload.customer_name || null,
          payload.remarks || null,
          payload.device_id || null,
          paymentStatus,
          payload.due_date || null,
          payload.created_offline || false,
        ]
      );
      saleRows = insertResult.rows;
    } catch (err) {
      if (err && err.code === '23505') {
        // Lost a race against another request carrying the same
        // local_transaction_id — the UNIQUE(local_transaction_id) constraint
        // already applied this sale. Roll back and return the existing record
        // so the caller sees a success instead of a 500.
        await client.query('ROLLBACK');
        const { rows: existingRows } = await client.query(
          'SELECT * FROM sales WHERE local_transaction_id = $1 LIMIT 1',
          [payload.local_transaction_id]
        );
        if (existingRows.length) {
          return { ...existingRows[0], items: [], payments: [] };
        }
      }
      throw err;
    }

    for (const item of preparedItems) {
      await client.query(
        `INSERT INTO sale_items (
          sale_item_id, sale_id, product_id, uom_id, quantity, unit_price,
          line_discount, line_total, cost_price, tax_amount, batch_number, expiry_date
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          item.sale_item_id,
          saleId,
          item.product_id,
          item.uom_id,
          item.quantity,
          item.unit_price,
          item.line_discount,
          item.line_total,
          item.cost_price,
          item.tax_amount,
          item.batch_number,
          item.expiry_date,
        ]
      );
      // Persist the FEFO/override lot split so a void/refund restores the exact
      // batches it drew from.
      if (item.allocations && item.allocations.length) {
        for (const alloc of item.allocations) {
          await productBatchRepo.recordSaleItemBatch(
            {
              sale_item_id: item.sale_item_id,
              batch_id: alloc.batch_id,
              quantity: alloc.quantity,
              cost_price: alloc.cost_price,
            },
            client,
          );
        }
      }
    }

    const createdPayments = [];
    for (const payment of payments) {
      createdPayments.push(await insertPayment(saleId, payment, actorId, client));
    }

    if (payload.customer_id) {
      for (const payment of createdPayments) {
        await client.query(
          `INSERT INTO customer_payments (payment_id, customer_id, sale_id, amount, payment_method, payment_date)
           VALUES ($1, $2, $3, $4, $5, now())`,
          [
            uuidv4(),
            payload.customer_id,
            saleId,
            asNumber(payment.amount),
            payment.payment_method || 'CASH',
          ]
        );
      }
    }

    await auditRepo.writeLog(actorId, 'CREATE_SALE', 'SALE', saleId, {
      invoice_number: saleRows[0].invoice_number,
      total_amount: totalAmount,
      item_count: preparedItems.length,
    }, client);

    await client.query('COMMIT');
    cache.delByPattern('reports:*').catch(() => {});

    // Fire LOW_STOCK alerts after the sale commits so a rolled-back sale never
    // leaves orphan notifications. Non-blocking — POS latency is unaffected;
    // the 24h dedup + recipients guard run inside the notification service.
    for (const candidate of lowStockCandidates) {
      branchRepo.getBranchById(candidate.branchId)
        .then((branch) => {
          if (!branch) return null;
          return notificationService.createLowStockNotification({
            product: candidate.product,
            branch,
            newQuantity: candidate.newQuantity,
            performedBy: actorId,
            threshold: candidate.threshold,
          });
        })
        .catch((e) => console.error('low-stock notification error', e && e.message));
    }

    return {
      ...saleRows[0],
      items: preparedItems,
      payments: createdPayments,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getSaleById(id) {
  const sale = await salesRepo.getSaleById(id);
  if (!sale) throw new AppError('Sale not found.', { status: 404 });
  return sale;
}

async function getSaleItems(id) {
  const sale = await getSaleById(id);
  return sale.items || [];
}

function toIsoDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function resolveSalesPeriod(period) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endDate = toIsoDate(today);
  switch ((period || 'today').toLowerCase()) {
    case 'today':
      return { startDate: endDate, endDate, period: 'today' };
    case 'week': {
      const day = today.getDay(); // 0=Sun
      const diff = day === 0 ? 6 : day - 1; // Monday start
      const start = new Date(today);
      start.setDate(today.getDate() - diff);
      return { startDate: toIsoDate(start), endDate, period: 'week' };
    }
    case 'month': {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      return { startDate: toIsoDate(start), endDate, period: 'month' };
    }
    case 'year': {
      const start = new Date(today.getFullYear(), 0, 1);
      return { startDate: toIsoDate(start), endDate, period: 'year' };
    }
    case 'total':
      return { startDate: null, endDate: null, period: 'total' };
    default:
      return { startDate: endDate, endDate, period: 'today' };
  }
}

async function getSalesStats(query = {}, actor = null) {
  const branchId = query.branchId || (actor && (actor.branch_id || actor.branchId)) || null;
  const { startDate, endDate, period } = resolveSalesPeriod(query.period);
  const stats = await salesRepo.getSalesStats({ startDate, endDate, branchId });
  return { ...stats, startDate, endDate, period, branch_id: branchId };
}

async function listSales(query) {
  const { q, customerId, branchId, status, startDate, endDate, page = 1, limit = 25 } = query || {};
  const filters = { q, customerId, branchId, status, startDate, endDate };
  const lim = Number(limit);
  const offset = (Number(page) - 1) * lim;
  const [sales, total] = await Promise.all([
    salesRepo.listSales({ ...filters, limit: lim, offset }),
    salesRepo.countSales(filters),
  ]);
  return { sales, total };
}

async function getSaleReceipt(id, actor = null) {
  const client = await pool.connect();
  const actorId = getActorId(actor);

  try {
    const sale = await getSaleById(id);
    const { rows: existingReceipts } = await client.query('SELECT * FROM receipts WHERE sale_id = $1 LIMIT 1', [id]);

    let receipt = existingReceipts[0];
    if (!receipt) {
      const { rows } = await client.query(
        `INSERT INTO receipts (receipt_id, sale_id, receipt_number, printed_at, printed_by)
         VALUES ($1,$2,$3,now(),$4)
         RETURNING *`,
        [uuidv4(), id, `RCPT-${Date.now()}`, actorId || null]
      );
      receipt = rows[0];
    }

    const { rows: payments } = await client.query(
      'SELECT payment_method, amount, reference_number FROM payments WHERE sale_id = $1 ORDER BY payment_date',
      [id]
    );

    return { receipt, sale: { ...sale, payments } };
  } finally {
    client.release();
  }
}

async function restoreSaleInventory(saleId, branchId, client) {
  const { rows: items } = await client.query(
    `SELECT si.product_id, si.quantity, p.product_name, p.cost_price, p.expiry_required
     FROM sale_items si
     JOIN products p ON p.product_id = si.product_id
     WHERE si.sale_id = $1`,
    [saleId]
  );

  const { rows: allocRows } = await client.query(
    `SELECT sib.batch_id, sib.quantity, si.product_id
     FROM sale_item_batches sib
     JOIN sale_items si ON si.sale_item_id = sib.sale_item_id
     WHERE si.sale_id = $1`,
    [saleId]
  );

  for (const item of items) {
    await client.query(
      `UPDATE product_branch_inventory
       SET quantity_on_hand = quantity_on_hand + $1,
           available_quantity = COALESCE(available_quantity, 0) + $1,
           last_updated = now(),
           updated_at = now()
       WHERE product_id = $2
         AND branch_id = $3`,
      [item.quantity, item.product_id, branchId]
    );

    // Restore the exact lots recorded at sale time. Sales created before the
    // batch ledger existed (no sale_item_batches rows) fall back to the
    // sentinel fill batch so the aggregate and ledger stay in sync.
    const allocs = allocRows.filter((a) => a.product_id === item.product_id);
    if (allocs.length) {
      for (const alloc of allocs) {
        await productBatchRepo.incrementBatch(alloc.batch_id, alloc.quantity, client);
      }
    } else {
      await productBatchService.addStockToBatch(
        client,
        {
          product: {
            product_id: item.product_id,
            product_name: item.product_name,
            cost_price: item.cost_price,
            expiry_required: false,
          },
          branch_id: branchId,
          batch_number: null,
          expiry_date: null,
          quantity: Number(item.quantity),
          createdBy: null,
        },
      );
    }
  }
}

async function voidSale(id, actor = null) {
  const actorId = getActorId(actor);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM sales WHERE sale_id = $1 LIMIT 1', [id]);
    const sale = rows[0];
    if (!sale) throw new AppError('Sale not found.', { status: 404 });
    if (sale.status === 'VOID') {
      await client.query('COMMIT');
      return sale;
    }
    if (sale.status === 'REFUNDED' || Number(sale.refunded_amount) > 0) {
      throw new AppError('Refunded sales cannot be voided.', { status: 409 });
    }

    await restoreSaleInventory(id, sale.branch_id, client);

    const { rows: updatedRows } = await client.query(
      `UPDATE sales
       SET status = 'VOID',
           payment_status = 'VOID',
           updated_at = now()
       WHERE sale_id = $1
       RETURNING *`,
      [id]
    );

    await auditRepo.writeLog(actorId, 'VOID_SALE', 'SALE', id, { previous_status: sale.status }, client);
    await client.query('COMMIT');
    cache.delByPattern('reports:*').catch(() => {});
    return updatedRows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function refundSale(id, payload = {}, actor = null) {
  const actorId = getActorId(actor);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM sales WHERE sale_id = $1 LIMIT 1', [id]);
    const sale = rows[0];
    if (!sale) throw new AppError('Sale not found.', { status: 404 });
    if (sale.status === 'VOID') throw new AppError('Voided sales cannot be refunded.', { status: 409 });
    if (sale.status === 'REFUNDED') throw new AppError('Sale is already fully refunded.', { status: 409 });

    const alreadyRefunded = Number(sale.refunded_amount) || 0;
    const maxRefundable = Number(sale.total_amount) - alreadyRefunded;
    if (maxRefundable <= 0) throw new AppError('No amount left to refund.', { status: 409 });

    const refundAmount = payload.amount ? Math.min(Number(payload.amount), maxRefundable) : maxRefundable;
    if (refundAmount <= 0) throw new AppError('Refund amount must be greater than 0.', { status: 400 });

    const totalRefunded = alreadyRefunded + refundAmount;
    const isPartial = totalRefunded < Number(sale.total_amount);
    const newStatus = isPartial ? 'PARTIALLY_REFUNDED' : 'REFUNDED';

    // Partial refunds are money-only. Only a refund that settles the full sale
    // returns the sold quantities to stock (and the batch ledger).
    if (!isPartial) {
      await restoreSaleInventory(id, sale.branch_id, client);
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE sales
       SET status = $2,
           payment_status = $2,
           refunded_amount = $3,
           remarks = COALESCE($4, remarks),
           updated_at = now()
       WHERE sale_id = $1
       RETURNING *`,
      [id, newStatus, totalRefunded, payload.reason || null]
    );

    await auditRepo.writeLog(actorId, 'REFUND_SALE', 'SALE', id, {
      amount: refundAmount,
      total_refunded: totalRefunded,
      is_partial: isPartial,
      reason: payload.reason || null,
    }, client);

    await client.query('COMMIT');
    cache.delByPattern('reports:*').catch(() => {});
    return updatedRows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createSale,
  getSaleById,
  getSaleItems,
  listSales,
  getSaleReceipt,
  voidSale,
  refundSale,
  getSalesStats,
};
