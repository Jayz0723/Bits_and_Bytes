const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const { createStoreServer } = require('../server.cjs');
const { chromium } = require('./browser.cjs');
(async () => {
    const directory = fs.mkdtempSync(path.resolve('tmp/admin-pages-'));
    const filename = path.join(directory, 'store.sqlite');
    const server = createStoreServer(filename);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const routes = [
        '/admin',
        '/orders',
        '/orders/',
        '/list',
        '/users',
        '/addresses',
        '/chats',
        '/returns',
        '/activity',
    ];
    let browser;
    try {
        const register = async (email, name) => {
            const r = await fetch(origin + '/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, name, password: 'admin-test-password' }),
            });
            assert.equal(r.status, 200);
            return r.headers.get('set-cookie').split(';')[0];
        };
        const ownerCookie = await register('owner@example.com', 'Store Owner');
        const customerCookie = await register(
            'customer@example.com',
            '<img src=x onerror=alert(1)>'
        );
        for (const route of routes) {
            let r = await fetch(origin + route);
            assert.equal(r.status, 401);
            assert.doesNotMatch(await r.text(), /customer@example.com/);
            r = await fetch(origin + route, { headers: { Cookie: customerCookie } });
            assert.equal(r.status, 403);
        }
        const db = new DatabaseSync(filename);
        const owner = db.prepare('SELECT id FROM users WHERE email=?').get('owner@example.com').id;
        db.prepare('INSERT INTO owner_accounts VALUES(?)').run(owner);
        const now = new Date().toISOString();
        const order = {
            id: 'BB-TEST',
            items: [{ quantity: 1, name: 'Test laptop', price: 50000 }],
            total: 50150,
            createdAt: now,
            paymentMethod: 'Cash on Delivery',
            paymentStatus: 'Due on delivery',
            recipient: { firstName: 'Test', surname: 'Buyer' },
            contact: { phone: '09123456789' },
            address: { street: '123 Test Street', city: 'Test City', country: 'Philippines' },
            delivery: { label: 'Standard delivery', method: 'delivery' },
            events: [{ step: 0, time: now }],
        };
        db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(
            order.id,
            owner,
            'test',
            JSON.stringify(order),
            now
        );
        db.prepare('INSERT INTO address_books VALUES(?,?,?)').run(
            owner,
            JSON.stringify({
                addresses: [
                    {
                        id: 'test',
                        label: 'Home',
                        recipient: { firstName: 'Test' },
                        phone: '09123456789',
                        address: order.address,
                    },
                ],
                defaultId: 'test',
            }),
            1
        );
        db.prepare(
            'INSERT INTO chat_records(user_id,message,reply,status,created_at) VALUES(?,?,?,?,?)'
        ).run(owner, '<script>alert(1)</script>', 'Safe reply', 'answered', now);
        db.prepare('INSERT INTO return_requests VALUES(?,?,?,?,?)').run(
            'RR-TEST',
            owner,
            order.id,
            JSON.stringify({
                id: 'RR-TEST',
                orderId: order.id,
                reason: 'Other',
                details: 'Testing return display',
                amount: 50150,
                status: 'Request recorded',
                createdAt: now,
            }),
            now
        );
        for (let i = 0; i < 30; i++)
            db.prepare('INSERT INTO activity_records(user_id,action,created_at) VALUES(?,?,?)').run(
                owner,
                'test.record.' + i,
                now
            );
        for (const route of routes) {
            const r = await fetch(origin + route, { headers: { Cookie: ownerCookie } });
            assert.equal(r.status, 200, route);
            const html = await r.text();
            assert.doesNotMatch(html, /password_hash|token_hash|admin-test-password/);
            assert.match(r.headers.get('cache-control'), /no-store/);
        }
        const injection = await fetch(origin + '/users?q=' + encodeURIComponent("' OR 1=1 --"), {
            headers: { Cookie: ownerCookie },
        });
        assert.match(await injection.text(), /No records found/);
        browser = await chromium.launch({ channel: 'msedge', headless: true });
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(origin + '/orders');
        await page.locator('[name=email]').fill('owner@example.com');
        await page.locator('[name=password]').fill('admin-test-password');
        await page.locator('button[type=submit]').click();
        await page.locator('table').waitFor();
        await page.getByText('View details', { exact: false }).click();
        assert.match(await page.locator('table').textContent(), /123 Test Street/);
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            for (const route of [
                '/orders',
                '/users',
                '/addresses',
                '/chats',
                '/returns',
                '/activity',
            ]) {
                await page.goto(origin + route);
                assert.ok(
                    await page.evaluate(
                        () => document.documentElement.scrollWidth <= innerWidth + 1
                    ),
                    route
                );
                assert.equal(await page.locator('table').count(), 1);
            }
            await page.goto(origin + '/orders');
            await page.screenshot({
                path: path.resolve(`images/previews/admin-records-${width}.png`),
            });
        }
        await page.goto(origin + '/activity');
        await page.getByRole('link', { name: 'Next →' }).click();
        assert.match(await page.locator('caption').textContent(), /Page 2/);
        await page.goto(origin + '/users');
        assert.equal(await page.locator('td img').count(), 0);
        await page.locator('#recordQuery').fill('customer@example.com');
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        assert.equal(await page.locator('tbody tr').count(), 1);
        db.prepare('DELETE FROM owner_accounts WHERE user_id=?').run(owner);
        await page.goto(origin + '/orders');
        assert.match(await page.locator('h1').textContent(), /Owner access required/);
        await page.locator('#ownerSignOut').click();
        await page.locator('#ownerLogin').waitFor();
        assert.deepEqual(errors, []);
        db.close();
        console.log(
            'Passed owner login, all record routes, search, pagination, escaping, revocation, signout, no secret fields, and desktop/mobile layouts.'
        );
    } finally {
        await browser?.close();
        await new Promise((resolve) => server.close(resolve));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
