const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createStoreServer } = require('../server.cjs');
const { loadShopRules } = require('../records-service.cjs');
(async () => {
    const folder = fs.mkdtempSync(path.resolve('tmp/records-test-'));
    const file = path.join(folder, 'store.sqlite');
    const options = {
        chat: {
            mode: 'ai',
            apiKey: 'test-key',
            fetchImpl: async () => ({
                ok: true,
                json: async () => ({
                    output: [
                        {
                            type: 'message',
                            content: [{ type: 'output_text', text: 'Test server reply' }],
                        },
                    ],
                }),
            }),
        },
    };
    let server;
    let origin;
    async function start() {
        server = createStoreServer(file, options);
        server.listen(0, '0.0.0.0');
        await once(server, 'listening');
        origin = 'http://127.0.0.2:' + server.address().port;
    }
    async function call(route, method = 'GET', body, cookie = '') {
        const r = await fetch(origin + route, {
            method,
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return {
            status: r.status,
            data: await r.json(),
            cookie: r.headers.get('set-cookie')?.split(';')[0],
        };
    }
    await start();
    try {
        const jsonFile = (name) => path.join(folder, 'json', name + '.json');
        const readList = (name) => JSON.parse(fs.readFileSync(jsonFile(name), 'utf8'));
        assert.deepEqual(readList('orders'), []);
        const one = await call('/api/register', 'POST', {
            name: 'First buyer',
            email: 'one@example.com',
            password: 'test-password-123',
        });
        assert.equal(one.status, 200);
        const two = await call('/api/register', 'POST', {
            name: 'Second buyer',
            email: 'two@example.com',
            password: 'test-password-456',
        });
        assert.equal(two.status, 200);
        const p = loadShopRules().catalog.find((p) => p.id === 'part-msi-a650bn');
        const input = {
            id: 'BB-0123456789ABCDEF',
            items: [{ id: p.id, productId: p.id, price: p.price, quantity: 1 }],
            recipient: { firstName: 'First', surname: 'Buyer' },
            contact: { email: 'one@example.com', phone: '09123456789' },
            address: {
                street: '123 Example Street',
                province: 'Metro Manila',
                city: 'Quezon City',
                barangay: 'Commonwealth',
                postalCode: '1100',
                country: 'Philippines',
            },
            delivery: { method: 'delivery', service: 'standard' },
            paymentMethod: 'Cash on Delivery',
            total: p.price + 150,
        };
        assert.equal((await call('/api/orders', 'POST', input)).status, 401);
        assert.equal(
            (await call('/api/orders', 'POST', { ...input, total: 1 }, one.cookie)).status,
            409
        );
        assert.equal(
            (
                await call(
                    '/api/orders',
                    'POST',
                    { ...input, items: [{ ...input.items[0], price: 1 }] },
                    one.cookie
                )
            ).status,
            409
        );
        const saved = await call('/api/orders', 'POST', input, one.cookie);
        assert.equal(saved.status, 201, JSON.stringify(saved.data));
        const { DatabaseSync } = require('node:sqlite');
        const inventoryDb = new DatabaseSync(file);
        assert.equal(inventoryDb.prepare('SELECT remaining FROM inventory_stock WHERE sku=?').get(p.id).remaining, p.stock - 1);
        inventoryDb.close();
        assert.equal(saved.data.order.sample, false);
        assert.equal(saved.data.order.paymentStatus, 'Due on delivery');
        assert.equal(
            (await call('/api/orders', 'POST', input, one.cookie)).data.order.id,
            saved.data.order.id
        );
        assert.equal((await call('/api/orders', 'GET', null, two.cookie)).data.orders.length, 0);
        const rules = loadShopRules();
        const laptop = rules.catalog.find((p) => p.id === 'lap-msi-modern-14-c13m');
        const variant = rules.productWithVariant(laptop, laptop.variants.defaultId);
        const config = { promotion: 'none', upgrades: ['warranty-extended'], addons: [] };
        const price = variant.price + rules.productConfigurationOptions(variant).upgrades[0].price;
        const configured = {
            ...input,
            id: 'BB-2222222222222222',
            items: [
                {
                    productId: laptop.id,
                    variantId: variant.variantId,
                    configuration: config,
                    quantity: 1,
                    price,
                },
            ],
            total: price + 150,
        };
        const configSaved = await call('/api/orders', 'POST', configured, one.cookie);
        assert.equal(configSaved.status, 201, JSON.stringify(configSaved.data));
        assert.match(configSaved.data.order.items[0].name, /Configured/);
        const available = (await call('/api/stock')).data;
        assert.equal(available[p.id], p.stock - 1);
        const exportedLaptop = readList('catalog').find((item) => item.id === laptop.id);
        for (const option of laptop.variants.options) {
            const expected = option.stock - Number(option.id === variant.variantId);
            assert.equal(available[laptop.id + '::' + option.id], expected);
            assert.equal(exportedLaptop.variants.options.find((v) => v.id === option.id).stock, expected);
        }
        const parts = Object.fromEntries(Object.entries(rules.pcParts).map(([k, v]) => [k, v[0]]));
        parts.psu = rules.pcParts.psu.at(-1);
        parts.case = rules.pcParts.case.find((c) => c.supports.includes(parts.motherboard.size));
        assert.equal(rules.getCompatibilityMessages(parts).errors.length, 0);
        const buildPrice = Object.values(parts).reduce((sum, p) => sum + p.price, 0);
        const build = {
            ...input,
            id: 'BB-3333333333333333',
            items: [
                {
                    id: 'custom-build-1',
                    price: buildPrice,
                    quantity: 1,
                    buildParts: Object.fromEntries(
                        Object.entries(parts).map(([k, p]) => [k, p.name])
                    ),
                },
            ],
            total: buildPrice + 150,
        };
        assert.equal((await call('/api/orders', 'POST', build, one.cookie)).status, 201);
        const stock = await call(
            '/api/orders',
            'POST',
            {
                ...input,
                id: 'BB-1111111111111111',
                items: [{ ...input.items[0], quantity: 50 }],
                total: p.price * 50 + 150,
            },
            one.cookie
        );
        assert.equal(stock.status, 409);
        const cross = await fetch(origin + '/api/orders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: one.cookie,
                Origin: 'https://unrelated.example',
            },
            body: JSON.stringify(input),
        });
        assert.equal(cross.status, 403);
        for (const endpoint of ['/data/store.sqlite', '/.env', '/backend/manage.py'])
            assert.equal((await fetch(origin + endpoint)).status, 404);
        assert.equal(
            (
                await call(
                    '/api/chat',
                    'POST',
                    { messages: [{ role: 'user', content: 'Which laptop?' }] },
                    one.cookie
                )
            ).status,
            200
        );
        assert.equal(
            (await call('/api/chat-history', 'GET', null, one.cookie)).data.messages.length,
            1
        );
        assert.equal(
            (await call('/api/chat-history', 'GET', null, two.cookie)).data.messages.length,
            0
        );
        const book = {
            revision: 0,
            defaultId: 'home',
            addresses: [
                {
                    id: 'home',
                    label: 'Home',
                    recipient: input.recipient,
                    phone: input.contact.phone,
                    address: input.address,
                },
            ],
        };
        assert.equal((await call('/api/addresses', 'PUT', book, one.cookie)).status, 200);
        assert.deepEqual(Object.keys(readList('users')[0]).sort(), ['email', 'id', 'name']);
        assert.equal(readList('orders').length, 3);
        assert.deepEqual(readList('orders')[0], saved.data.order);
        assert.deepEqual(readList('addresses')[0].addresses, book.addresses);
        assert.equal(readList('chats')[0].message, 'Which laptop?');
        assert.equal((await fetch(origin + '/data/json/orders.json')).status, 404);
        const cart = { kind: 'cart', items: [{ id: p.id, quantity: 1 }] };
        assert.equal((await call('/api/shopping-selection', 'PUT', cart, one.cookie)).status, 200);
        assert.equal(readList('shopping')[0].items[0].id, p.id);
        fs.unlinkSync(jsonFile('orders'));
        await new Promise((resolve) => server.close(resolve));
        await start();
        const stockAfterRestart = (await call('/api/stock')).data;
        assert.equal(stockAfterRestart[p.id], p.stock - 1);
        assert.equal(readList('orders').length, 3);
        const login = await call('/api/login', 'POST', {
            email: 'one@example.com',
            password: 'test-password-123',
        });
        assert.equal(login.status, 200);
        assert.equal(login.data.orders.length, 3);
        assert.equal(login.data.book.addresses.length, 1);
        assert.equal(
            (await call('/api/chat-history', 'GET', null, login.cookie)).data.messages.length,
            1
        );
        const { execFileSync } = require('node:child_process');
        const manage = (...args) =>
            execFileSync('python', ['backend/manage.py', '--database', file, ...args], {
                encoding: 'utf8',
            });
        assert.match(manage('summary'), /orders: 3/);
        const returnBody = {
            orderId: saved.data.order.id,
            reason: 'Other',
            details: 'Testing a damaged item return.',
        };
        assert.equal((await call('/api/returns', 'POST', returnBody, login.cookie)).status, 400);
        manage('confirm-payment', saved.data.order.id, '--reference', 'TEST-RECEIPT');
        for (let i = 0; i < 4; i++) manage('advance-order', saved.data.order.id, '--confirm');
        const request = await call('/api/returns', 'POST', returnBody, login.cookie);
        assert.equal(request.status, 201, JSON.stringify(request.data));
        assert.equal((await call('/api/returns', 'POST', returnBody, login.cookie)).status, 409);
        const otherLogin = await call('/api/login', 'POST', {
            email: 'two@example.com',
            password: 'test-password-456',
        });
        assert.equal(
            (
                await call(
                    '/api/returns',
                    'PATCH',
                    { id: request.data.request.id },
                    otherLogin.cookie
                )
            ).status,
            404
        );
        assert.equal(
            (await call('/api/returns', 'PATCH', { id: request.data.request.id }, login.cookie))
                .data.request.status,
            'Withdrawn'
        );
        assert.equal(readList('orders')[0].paymentStatus, 'Paid');
        assert.equal((await call('/api/stock')).data[p.id], p.stock - 1);
        assert.equal(readList('returns')[0].status, 'Withdrawn');
        const backup = path.join(folder, 'backup.sqlite');
        const discountedProduct = loadShopRules().catalog.find((item) => item.stock >= 3 && item.price >= 10000);
        const promoOrder = (id) => ({ ...input, id, items: [{ productId: discountedProduct.id, price: discountedProduct.price, quantity: 1 }], voucher: { code: 'welcome10' }, total: discountedProduct.price - Math.min(discountedProduct.price * 0.1, 1500) + 150 });
        assert.equal((await call('/api/orders', 'POST', promoOrder('BB-AAAAAAAAAAAAAAAA'), one.cookie)).status, 201);
        assert.equal((await call('/api/orders', 'POST', promoOrder('BB-BBBBBBBBBBBBBBBB'), one.cookie)).status, 409);
        assert.equal((await call('/api/orders', 'POST', promoOrder('BB-CCCCCCCCCCCCCCCC'), two.cookie)).status, 201);
        assert.equal((await call('/api/orders', 'POST', promoOrder('BB-AAAAAAAAAAAAAAAA'), one.cookie)).status, 201);
        manage('backup', backup);
        assert.ok(fs.statSync(backup).size > 0);
        console.log(
            'Passed shared records: restart persistence, login, address book, isolated orders/chat, tampered totals, stock limits, duplicate requests, cross-site rejection, private-file protection.'
        );
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
