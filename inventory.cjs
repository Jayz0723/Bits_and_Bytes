const { applyAvailableStock } = require('./js/inventory.js');

function availableStock(db) {
    const reserved = new Map(db.prepare(
        'SELECT sku, SUM(quantity) AS quantity FROM stock_reservations GROUP BY sku'
    ).all().map((row) => [row.sku, row.quantity]));
    const available = {};
    function record(sku, quantity) {
        if (Number.isSafeInteger(quantity))
            available[sku] = Math.max(0, quantity - (reserved.get(sku) || 0));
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
    return available;
}

module.exports = { availableStock, applyAvailableStock };
