const { applyAvailableStock } = require('./js/inventory.js');

function availableStock(db) {
    return Object.fromEntries(db.prepare('SELECT sku, remaining FROM inventory_stock').all()
        .map((row) => [row.sku, row.remaining]));
}

function initializeStock(db) {
    db.exec('CREATE TABLE IF NOT EXISTS inventory_stock (sku TEXT PRIMARY KEY, configured INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK(remaining >= 0))');
    const reserved = new Map(db.prepare(
        'SELECT sku, SUM(quantity) AS quantity FROM stock_reservations GROUP BY sku'
    ).all().map((row) => [row.sku, row.quantity]));
    const insert = db.prepare('INSERT OR IGNORE INTO inventory_stock VALUES (?, ?, ?)');
    function record(sku, quantity) {
        if (Number.isSafeInteger(quantity))
            insert.run(sku, quantity, Math.max(0, quantity - (reserved.get(sku) || 0)));
    }
    for (const row of db.prepare('SELECT body FROM catalog_records').all()) {
        const product = JSON.parse(row.body);
        if (product.variants) {
            for (const variant of product.variants.options)
                record(product.id + '::' + variant.id, variant.stock ?? product.stock);
        } else {
            record(product.id, product.stock);
        }
    }
}

function adjustStock(db, input, userId) {
    const { sku, operation, quantity } = input || {};
    if (typeof sku !== 'string' || !sku || sku.length > 200 ||
        !['add', 'remove'].includes(operation) ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000)
        throw Object.assign(new Error('Choose a product and enter a quantity from 1 to 10,000.'), { status: 400 });

    const change = operation === 'add' ? quantity : -quantity;
    const update = db.prepare(`UPDATE inventory_stock
        SET configured = configured + ?, remaining = remaining + ?
        WHERE sku = ? AND configured + ? >= 0 AND remaining + ? >= 0`);
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = update.run(change, change, sku, change, change);
        if (!result.changes) {
            const exists = db.prepare('SELECT 1 FROM inventory_stock WHERE sku=?').get(sku);
            throw Object.assign(new Error(exists ? 'Cannot remove more than the available stock.' : 'Product not found.'),
                { status: exists ? 409 : 404 });
        }
        db.prepare('INSERT INTO activity_records (user_id, action, created_at) VALUES (?, ?, ?)')
            .run(userId, `stock.${operation}:${sku}:${quantity}`, new Date().toISOString());
        const remaining = db.prepare('SELECT remaining FROM inventory_stock WHERE sku=?').get(sku).remaining;
        db.exec('COMMIT');
        return { sku, remaining };
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

module.exports = { availableStock, initializeStock, adjustStock, applyAvailableStock };
