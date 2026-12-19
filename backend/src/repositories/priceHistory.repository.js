const db = require('../config/db');

const TABLE = 'price_history';

exports.createPriceHistory = async ({
  history_id,
  product_id,
  old_price = null,
  new_price = null,
  changed_by = null,
  effective_date = null,
  price_type = null,
  source = null,
  reference_type = null,
  reference_id = null,
  branch_id = null,
} = {}, client = db) => {
  const cols = ['history_id', 'product_id', 'old_price', 'new_price', 'changed_by', 'price_type', 'source', 'reference_type', 'reference_id', 'branch_id'];
  const params = [history_id, product_id || null, old_price, new_price, changed_by || null, price_type, source, reference_type, reference_id, branch_id || null];

  // If an effective_date is supplied, insert it into created_at column.
  if (effective_date) {
    cols.push('created_at');
    params.push(effective_date);
  }

  const placeholders = cols.map((_, i) => `$${i + 1}`);
  const q = `INSERT INTO ${TABLE} (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
  const { rows } = await client.query(q, params);
  return rows[0];
};

exports.getPriceHistoryById = async (history_id, client = db) => {
  const q = `SELECT * FROM ${TABLE} WHERE history_id = $1 LIMIT 1`;
  const { rows } = await client.query(q, [history_id]);
  return rows[0];
};

exports.listPriceHistoryByProduct = async (
    product_id,
    { limit = 50, offset = 0, branch_id = null } = {},
    client = db
) => {

    let q = `
        SELECT ph.*, p.product_name, pri.image_url, u.full_name AS changed_by_name, b.name AS branch_name
        FROM ${TABLE} ph
        LEFT JOIN products p ON p.product_id = ph.product_id
        LEFT JOIN product_images pri ON pri.product_id = ph.product_id AND pri.is_primary = TRUE
        LEFT JOIN users u ON u.user_id = ph.changed_by
        LEFT JOIN branches b ON b.branch_id = ph.branch_id
    `;
    const params = [];
    const where = [];

    if (product_id) {
        params.push(product_id);
        where.push(`ph.product_id = $${params.length}`);
    }
    if (branch_id) {
        params.push(branch_id);
        where.push(`ph.branch_id = $${params.length}`);
    }
    if (where.length > 0) {
        q += ` WHERE ${where.join(' AND ')}`;
    }

    params.push(limit);
    params.push(offset);

    q += `
        ORDER BY ph.created_at DESC
        LIMIT $${params.length - 1}
        OFFSET $${params.length}
    `;

    const { rows } = await client.query(q, params);

    return rows;
};
