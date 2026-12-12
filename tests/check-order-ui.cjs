const assert = require('node:assert/strict');
const fs = require('node:fs'),
    path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createStoreServer } = require('../server.cjs');
const { chromium } = require('./browser.cjs');
(async () => {
    const file = path.join(fs.mkdtempSync(path.resolve('tmp/order-ui-')), 'store.sqlite');
    const server = createStoreServer(file, { chat: { mode: 'local' } });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    let browser;
    try {
        const res = await fetch(origin + '/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Order reviewer',
                email: 'owner@example.com',
                password: 'test-password-123',
            }),
        });
        const cookie = res.headers.get('set-cookie').split(';')[0];
        const db = new DatabaseSync(file);
        const advance = (step) => fetch(origin + '/api/order-fulfillment', {
            method: 'PATCH',
            headers: { Cookie: cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'BB-000', step }),
        });
        assert.equal((await advance(1)).status, 403);
        db.prepare('INSERT INTO owner_accounts VALUES(1)').run();
        for (let i = 0; i < 28; i++) {
            const createdAt = new Date(Date.UTC(2026, 10, 1, i)).toISOString();
            const order = {
                id: 'BB-' + String(i).padStart(3, '0'),
                accountEmail: 'owner@example.com',
                createdAt,
                total: 1000 + i,
                subtotal: 1000 + i,
                items: [{ name: 'Test laptop', quantity: 1, price: 1000 + i }],
                paymentMethod: 'Bank transfer',
                paymentStatus: i < 27 ? 'Paid' : 'Awaiting payment confirmation',
                recipient: { firstName: 'Test', surname: 'Buyer' },
                contact: { phone: '09123456789' },
                address: { street: '123 Test Street', city: 'Manila', country: 'Philippines' },
                delivery: { method: 'delivery', fee: 0, label: 'Standard' },
                events: [{ step: 0, time: createdAt }],
            };
            db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(
                order.id,
                1,
                order.id,
                JSON.stringify(order),
                createdAt
            );
        }
        browser = await chromium.launch({ channel: 'msedge', headless: true });
        const context = await browser.newContext();
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page
            .context()
            .addCookies([{ name: 'bb_session', value: cookie.split('=')[1], url: origin }]);
        await page.goto(origin + '/orders');
        await page.selectOption('[name=payment]', 'Paid');
        await page.selectOption('[name=sort]', 'highest');
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        assert.equal(await page.locator('.order-main').count(), 25);
        assert.match(await page.locator('.order-reference').first().innerText(), /BB-026/);
        await page.getByRole('link', { name: 'Next →' }).click();
        assert.match(page.url(), /payment=Paid/);
        assert.match(page.url(), /sort=highest/);
        assert.equal(await page.locator('.order-main').count(), 2);
        await page.goto(origin + '/orders?payment=Paid&q=BB-027');
        assert.equal(await page.locator('.record-empty').count(), 1);
        await page.goto(origin + '/sales?q=BB-027');
        assert.equal(await page.locator('.record-empty').count(), 1);
        await page.goto(origin + '/orders?sort=oldest&q=BB-000');
        assert.equal(await page.locator('.order-main').count(), 1);
        assert.equal((await advance(3)).status, 409);
        await page.selectOption('.shipment-editor select', '1');
        await Promise.all([
            page.waitForNavigation(),
            page.getByRole('button', { name: 'Save status' }).click(),
        ]);
        assert.match(await page.locator('.shipment-editor option:checked').innerText(), /Preparing items/);
        assert.equal((await advance(1)).status, 409);
        const exported = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'json/orders.json')));
        assert.equal(exported.find((o) => o.id === 'BB-000').events.at(-1).status, 'Preparing items');
        const tracking = await page.context().newPage();
        await tracking.route(/^https?:/, (route) =>
            route.request().url().startsWith(origin) ? route.continue() : route.abort()
        );
        await tracking.goto(origin + '/pages/tracking.html?order=BB-000');
        await tracking.waitForFunction(() =>
            document.getElementById('trackingCurrentStatus')?.textContent === 'Preparing your items'
        );
        await tracking.close();
        await page.goto(origin + '/orders?q=BB-027');
        assert.equal(await page.locator('.shipment-editor option').count(), 5);
        await page.getByLabel('Receipt or payment reference').fill('TEST-CASH-027');
        await Promise.all([
            page.waitForNavigation(),
            page.getByRole('button', { name: 'Confirm payment received' }).click(),
        ]);
        assert.equal(await page.locator('.payment-editor').count(), 0);
        for (let step = 1; step <= 4; step++) {
            await page.selectOption('.shipment-editor select', String(step));
            await Promise.all([
                page.waitForNavigation(),
                page.getByRole('button', { name: 'Save status' }).click(),
            ]);
        }
        const delivered = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'json/orders.json')))
            .find((order) => order.id === 'BB-027');
        assert.equal(delivered.paymentStatus, 'Paid');
        assert.equal(delivered.paymentReference, 'TEST-CASH-027');
        assert.ok(Date.parse(delivered.paymentConfirmedAt));
        assert.equal(delivered.events.at(-1).status, 'Delivered');
        await page.goto(origin + '/pages/tracking.html?order=BB-027', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() =>
            document.querySelector('#trackingPaymentBadge')?.textContent === 'Paid' &&
            document.querySelector('#trackingCurrentStatus')?.textContent === 'Delivered'
        );
        assert.ok(await page.getByText('TEST-CASH-027', { exact: true }).isVisible());
        await page.goto(origin + '/sales?q=BB-027');
        assert.match(await page.locator('.order-overview').innerText(), /1,027\.00/);
        assert.match(await page.locator('.order-overview').innerText(), /Revenue from paid orders/);
        assert.equal(await page.locator('tbody tr').count(), 1);
        await page.goto(origin + '/orders?q=BB-027');
        for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.locator('summary').first().click();
            if (!((await page.locator('details').first().getAttribute('open')) !== null))
                await page.locator('summary').first().click();
            assert.ok(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
            );
            assert.match(await page.locator('.order-detail-grid').innerText(), /123 Test Street/);
            await page
                .locator('.orders-table')
                .screenshot({ path: 'images/previews/order-details-' + width + '.png' });
        }
        await page.selectOption('#recordPage', '/users');
        await page.waitForURL('**/users');
        assert.equal(await page.locator('h1').innerText(), 'Users');
        await page.getByRole('button', { name: 'Refresh records' }).click();
        await page.waitForLoadState();
        assert.deepEqual(errors, []);
        db.close();
        console.log(
            'Passed order filters, search combination, sorting, preserved pagination, expanded details, mobile cards/navigation and refresh.'
        );
    } finally {
        await browser?.close();
        await new Promise((r) => server.close(r));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
