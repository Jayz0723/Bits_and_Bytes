const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { salesWindow, summarizeSales } = require('../sales-analytics.cjs');
const { createAdminPages } = require('../admin-pages.cjs');

const period = salesWindow(7, new Date('2026-12-15T18:00:00Z'));
assert.deepEqual(period, { start: '2026-12-10', end: '2026-12-16' });
const body = { paymentStatus: 'Paid', total: 1150, delivery: { fee: 150 },
    paymentMethod: 'Cash on Delivery', items: [{ productId: 'laptop', name: 'Test laptop', quantity: 2 }] };
const rows = [
    { created_at: '2026-12-15T18:00:00Z', body: JSON.stringify(body), return_status: 'Requested' },
    { created_at: '2026-12-16T01:00:00Z', body: JSON.stringify({ ...body, paymentStatus: 'Due on delivery' }) },
    { created_at: '2026-12-01T01:00:00Z', body: JSON.stringify(body) },
];
const stats = summarizeSales(rows, period.start, period.end);
assert.equal(stats.count, 1);
assert.equal(stats.revenue, 1150);
assert.equal(stats.shipping, 150);
assert.equal(stats.returns, 1);
assert.equal(stats.products[0].units, 2);
assert.equal(stats.daily.length, 7);
assert.equal(stats.daily[6].revenue, 1150);
assert.equal(stats.daily[0].revenue, 0);
assert.equal(summarizeSales([], period.start, period.end).average, 0);

// Exercise the actual owner page query and HTML with an isolated database.
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT);
    CREATE TABLE orders (id TEXT, user_id INTEGER, body TEXT, created_at TEXT);
    CREATE TABLE return_requests (order_id TEXT, body TEXT, created_at TEXT);
    INSERT INTO users VALUES (1, 'owner@example.com');`);
const render = createAdminPages(db);
db.exec('INSERT INTO owner_accounts VALUES (1)');
db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?)').run('TEST', 1, JSON.stringify(body), new Date().toISOString());
let html = '';
const res = { setHeader() {}, writeHead(code) { assert.equal(code, 200); }, end(value) { html = value; } };
render('/sales', { url: '/sales?days=7', method: 'GET' }, res, { id: 1 });
assert.match(html, /Daily revenue/);
assert.match(html, /Test laptop/);
assert.match(html, /1,150/);
assert.match(html, /Last 7 days/);
render('/sales', { url: '/sales?q=missing&days=30', method: 'GET' }, res, { id: 1 });
assert.match(html, /No paid orders match/);
db.close();
console.log('Sales analytics passed: totals, dates, unpaid exclusion, zero days, returns and owner page filters.');
