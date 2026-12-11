const assert = require('node:assert/strict'),
    fs = require('node:fs'),
    path = require('node:path');
const { createStoreServer } = require('../server.cjs'),
    { DatabaseSync } = require('node:sqlite'),
    { chromium } = require('./browser.cjs');
const { validContactPhone, validInternationalAddress } = require('../js/international.js');
(async () => {
    assert.ok(validContactPhone('09171234567'));
    for (const bad of ['0917123456', '091712345678', '+639171234567', 'abcdefghijk'])
        assert.ok(!validContactPhone(bad));
    assert.ok(validContactPhone('+819012345678', 'Japan'));
    const file = path.join(
        fs.mkdtempSync(path.resolve('tmp/checkout-validation-')),
        'store.sqlite'
    );
    const server = createStoreServer(file, { chat: { mode: 'local' } });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route(/^https?:/, (r) =>
            new URL(r.request().url()).origin === origin ? r.continue() : r.abort()
        );
        let properties = {
            countrycode: 'PH',
            county: 'Laguna',
            city: 'Calamba',
            district: 'Poblacion, Calamba',
            locality: 'Canlubang',
            postcode: '4027',
            type: 'street',
            name: 'Test Street',
            housenumber: '123',
        };
        await page.route('**/api/map-reverse?*', (r) => r.fulfill({ json: { properties } }));
        await page.goto(origin + '/pages/cart.html');
        await page.evaluate(async () => {
            await storeDatabase.ready;
            await registerDemoAccount('Test Buyer', 'validation@example.com', 'test-password-123');
            addToCart(catalogProducts()[0]);
            renderCart();
        });
        await page.click('#checkoutButton');
        await page.fill('#checkoutFirstName', 'Test');
        await page.fill('#checkoutSurname', 'Buyer');
        await page.fill('#checkoutPhone', '0917123456');
        await page.getByRole('button', { name: 'Use map centre' }).click();
        await page.waitForFunction(() => document.getElementById('postalCode').value === '4027');
        assert.equal(await page.inputValue('#otherBarangay'), 'Canlubang');
        assert.equal(await page.inputValue('#streetAddress'), '123 Test Street');
        assert.equal(await page.inputValue('#provinceSelect'), 'Laguna');
        assert.match(await page.inputValue('#citySelect'), /Calamba/);
        assert.equal(
            await page.locator('#deliveryCheckoutForm').evaluate((f) => f.reportValidity()),
            false
        );
        await page.fill('#checkoutPhone', '09171234567');
        await page.check('[name=paymentMethod][value="Card Payment"]');
        await page.fill('#cardholderName', 'Test Buyer');
        await page.fill('#cardNumber', '4111111111111111');
        await page.fill('#cardExpiry', '1299');
        await page.fill('#cardSecurityCode', '123');
        assert.equal(
            await page.locator('#deliveryCheckoutForm').evaluate((f) => f.reportValidity()),
            false
        );
        await page.fill('#cardNumber', '4242424242424242');
        assert.equal(
            await page.locator('#deliveryCheckoutForm').evaluate((f) => f.reportValidity()),
            true
        );
        const cookies = await page.context().cookies();
        const cookie = cookies.find((c) => c.name === 'bb_session');
        const book = {
            revision: 0,
            defaultId: 'home',
            addresses: [
                {
                    id: 'home',
                    label: 'Home',
                    recipient: { firstName: 'Test', surname: 'Buyer' },
                    phone: '0917123456',
                    address: {
                        street: '123 Test',
                        barangay: 'Canlubang',
                        city: 'Calamba City',
                        province: 'Laguna',
                        postalCode: '4027',
                        country: 'Philippines',
                    },
                },
            ],
        };
        const request = await fetch(origin + '/api/addresses', {
            method: 'PUT',
            headers: { Cookie: 'bb_session=' + cookie.value, 'Content-Type': 'application/json' },
            body: JSON.stringify(book),
        });
        assert.equal(request.status, 400);
        for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.locator('#cardNumber').scrollIntoViewIfNeeded();
            assert.ok(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
            );
            await page
                .locator('#paymentDetail')
                .screenshot({ path: 'images/previews/payment-fields-' + width + '.png' });
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        properties = { countrycode: 'PH', county: 'Laguna', city: 'Calamba' };
        await page.getByRole('button', { name: 'Use map centre' }).click();
        await page.waitForFunction(() => document.getElementById('postalCode').value === '');
        assert.equal(await page.inputValue('#otherBarangay'), '');
        assert.equal(
            await page.locator('#deliveryCheckoutForm').evaluate((f) => f.reportValidity()),
            false
        );
        properties = {
            countrycode: 'PH',
            county: 'Laguna',
            city: 'Calamba',
            district: 'Canlubang',
            postcode: '4027',
            street: 'Test Street',
        };
        await page.getByRole('button', { name: 'Use map centre' }).click();
        await page.waitForFunction(() => document.getElementById('postalCode').value === '4027');
        let payload = '';
        page.on('request', (r) => {
            if (r.url().endsWith('/api/orders') && r.method() === 'POST') payload = r.postData();
        });
        await page.click('#reviewOrderButton');
        await page.click('#verifySamplePayment');
        await page.locator('#checkoutSuccess:visible').waitFor();
        assert.ok(payload);
        assert.ok(!payload.includes('4242'));
        assert.ok(!payload.includes('cardSecurityCode'));
        const invalid = JSON.parse(payload);
        invalid.id = 'BB-ABCDEF0123456789';
        invalid.contact.phone = '0917123456';
        const rejected = await fetch(origin + '/api/orders', {
            method: 'POST',
            headers: { Cookie: 'bb_session=' + cookie.value, 'Content-Type': 'application/json' },
            body: JSON.stringify(invalid),
        });
        assert.equal(rejected.status, 400);
        const db = new DatabaseSync(file, { readOnly: true });
        const order = JSON.parse(db.prepare('SELECT body FROM orders').get().body);
        assert.equal(order.paymentStatus, 'Awaiting payment confirmation');
        assert.ok(!JSON.stringify(order).includes('4242'));
        db.close();
        assert.deepEqual(errors, []);
        console.log(
            'Passed PH/international phone validation, server rejection, map autofill and missing fields, test-card validation, responsive layout and no card-data persistence.'
        );
    } finally {
        await browser.close();
        await new Promise((r) => server.close(r));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
