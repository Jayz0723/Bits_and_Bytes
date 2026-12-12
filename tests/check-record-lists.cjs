const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createStoreServer } = require('../server.cjs');
const { productReply } = require('../local-store-guide.cjs');
const { chromium } = require('./browser.cjs');
(async () => {
    const sample = [
        { name: 'Sample Laptop', brand: 'Sample', type: 'Laptop', price: 40000, specs: '16GB RAM' },
        { name: 'Sample Monitor', brand: 'Sample', type: 'Monitor', price: 9000, specs: 'HDMI' },
    ];
    const ask = (...texts) =>
        productReply(
            texts.map((content) => ({ role: 'user', content })),
            sample
        );
    assert.match(ask('hello'), /budget/);
    assert.match(ask('laptops under 50k', 'specifications'), /16GB RAM/);
    assert.match(ask('laptops under 50k', 'budget is 20k'), /no catalog matches/);
    assert.match(ask('laptop', 'monitor under 10k'), /Sample Monitor/);
    const file = path.join(fs.mkdtempSync(path.resolve('tmp/lists-')), 'store.sqlite');
    const server = createStoreServer(file, { chat: { mode: 'local' } });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    let browser;
    const routes = [
        'catalog',
        'payments',
        'sales',
        'deliveries',
        'vouchers',
        'reservations',
        'sessions',
        'owners',
        'profiles',
    ];
    try {
        const register = async (email) => {
            const r = await fetch(origin + '/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: 'Record buyer',
                    email,
                    password: 'test-password-123',
                }),
            });
            assert.equal(r.status, 200);
            return r.headers.get('set-cookie').split(';')[0];
        };
        const owner = await register('owner@example.com'),
            customer = await register('customer@example.com');
        const db = new DatabaseSync(file);
        db.prepare('INSERT INTO owner_accounts SELECT id FROM users WHERE email=?').run(
            'owner@example.com'
        );
        for (const route of routes) {
            assert.equal((await fetch(origin + '/' + route)).status, 401);
            assert.equal(
                (await fetch(origin + '/' + route, { headers: { Cookie: customer } })).status,
                403
            );
            const r = await fetch(origin + '/' + route, { headers: { Cookie: owner } });
            assert.equal(r.status, 200, route);
            assert.doesNotMatch(await r.text(), /password_hash|token_hash|test-password-123/);
        }
        assert.equal(
            (await fetch(origin + '/api/owner-photo?id=1', { headers: { Cookie: customer } }))
                .status,
            403
        );
        const save = async (items) =>
            fetch(origin + '/api/shopping-selection', {
                method: 'PUT',
                headers: { Cookie: customer, 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind: 'cart', items }),
            });
        assert.equal((await save([{ id: 'test', quantity: -1 }])).status, 400);
        assert.equal(
            (await save([{ id: 'test', name: '<script>bad()</script>', quantity: 1 }])).status,
            200
        );
        assert.equal((await save([{ id: 'test', quantity: 2 }])).status, 200);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM shopping_records').get().n, 1);
        browser = await chromium.launch({ channel: 'msedge', headless: true });
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page
            .context()
            .addCookies([{ name: 'bb_session', value: customer.split('=')[1], url: origin }]);
        await page.route(/^https?:/, (r) =>
            new URL(r.request().url()).origin === origin ? r.continue() : r.abort()
        );
        await page.goto(origin + '/');
        await page.evaluate(() => storeDatabase.ready);
        await page.evaluate(() => {
            saveWishlist(['lap-hp-victus-15']);
            saveCart([{ id: 'lap-hp-victus-15', name: 'HP Victus', quantity: 1 }]);
        });
        await page.evaluate(() => selectionQueue);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM shopping_records').get().n, 2);
        await page
            .context()
            .addCookies([{ name: 'bb_session', value: owner.split('=')[1], url: origin }]);
        await page.goto(origin + '/admin');
        for (const removed of ['carts', 'wishlists', 'comparisons']) {
            assert.equal((await fetch(origin + '/' + removed, { headers: { Cookie: owner } })).status, 404);
            assert.equal(await page.locator(`a[href="/${removed}"]`).count(), 0);
        }
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shopping_records').get().n, 2);
        assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
        );
        await page.screenshot({ path: 'images/previews/record-carts-mobile.png', fullPage: true });
        await page.goto(origin + '/catalog?q=lap-hp-victus-15');
        await page.getByRole('link', { name: 'see reservations' }).first().click();
        assert.equal(new URL(page.url()).pathname, '/reservations');
        assert.equal(await page.locator('#recordQuery').inputValue(), 'lap-hp-victus-15');
        db.close();
        console.log(
            'Passed all new owner routes, secret exclusion, customer denial, snapshot validation/upsert, browser save hooks, mobile view, and contextual guide replies.'
        );
    } finally {
        await browser?.close();
        await new Promise((r) => server.close(r));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
