const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initializeStock, adjustStock, availableStock } = require('../inventory.cjs');

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE catalog_records (body TEXT);
    CREATE TABLE stock_reservations (sku TEXT, quantity INTEGER);
    CREATE TABLE activity_records (user_id INTEGER, action TEXT, created_at TEXT);`);
db.prepare('INSERT INTO catalog_records VALUES (?)').run(JSON.stringify({
    id: 'test-laptop', stock: 4,
    variants: { defaultId: 'black', options: [{ id: 'black', stock: 4 }, { id: 'silver', stock: 2 }] },
}));
db.prepare('INSERT INTO stock_reservations VALUES (?, ?)').run('test-laptop::black', 1);
initializeStock(db);
assert.equal(availableStock(db)['test-laptop::black'], 3);
assert.equal(adjustStock(db, { sku: 'test-laptop::black', operation: 'add', quantity: 2 }, 1).remaining, 5);
assert.equal(adjustStock(db, { sku: 'test-laptop::black', operation: 'remove', quantity: 4 }, 1).remaining, 1);
assert.throws(() => adjustStock(db, { sku: 'test-laptop::black', operation: 'remove', quantity: 2 }, 1),
    (error) => error.status === 409);
assert.throws(() => adjustStock(db, { sku: 'missing', operation: 'add', quantity: 1 }, 1),
    (error) => error.status === 404);
assert.throws(() => adjustStock(db, { sku: 'test-laptop::black', operation: 'add', quantity: 1.5 }, 1),
    (error) => error.status === 400);
initializeStock(db);
assert.equal(availableStock(db)['test-laptop::black'], 1);
assert.equal(availableStock(db)['test-laptop::silver'], 2);
assert.equal(db.prepare('SELECT COUNT(*) AS count FROM activity_records').get().count, 2);
db.close();
console.log('Stock adjustments passed.');
