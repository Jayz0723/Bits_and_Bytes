// Server-side catalog rules reuse only trusted, checked-in product definitions.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {
    shippingDestinations,
    validInternationalAddress,
    validContactPhone,
    validPersonName,
} = require('./js/international.js');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function loadShopRules() {
    const app = fs.readFileSync(path.join(__dirname, 'js/app.js'), 'utf8');
    const section = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
    const source = ['data.js', 'product-descriptions.js', 'catalog-updates.js', 'vouchers.js']
        .map((file) => fs.readFileSync(path.join(__dirname, 'js', file), 'utf8'))
        .join('\n');
    return vm.runInNewContext(
        source +
            '\n' +
            app.match(/const computerPartProducts = \[[\s\S]*?\n\];/)[0] +
            '\n' +
            section('function productDescriptionFor(', '// Close-ups') +
            '\n' +
            section('function productConfigurationOptions(', 'function renderProductDetail(') +
            '\n' +
            section('function getCompatibilityMessages(', 'function updateBuildSummary(') +
            '\n({ catalog: catalogProducts(), productWithVariant, productConfigurationOptions, pcParts, getCompatibilityMessages, evaluateCartVoucher })',
        { money: (n) => 'PHP ' + n, paymentAmount: (n) => 'PHP ' + n },
        { timeout: 2000 }
    );
}

function createRecords(db) {
    const rules = loadShopRules();
    db.exec(`
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), request_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(user_id,request_id));
    CREATE TABLE IF NOT EXISTS stock_reservations (order_id TEXT NOT NULL REFERENCES orders(id), sku TEXT NOT NULL, quantity INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS redeemed_vouchers (user_id INTEGER NOT NULL REFERENCES users(id), code TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id), PRIMARY KEY(user_id, code));
    CREATE INDEX IF NOT EXISTS orders_owner ON orders(user_id,created_at);
    CREATE INDEX IF NOT EXISTS reserved_sku ON stock_reservations(sku);
    CREATE TABLE IF NOT EXISTS return_requests (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), order_id TEXT NOT NULL REFERENCES orders(id), body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_records (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), message TEXT NOT NULL, reply TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS activity_records (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), action TEXT NOT NULL, created_at TEXT NOT NULL);
  `);
    const activity = (user, action) =>
        db
            .prepare('INSERT INTO activity_records(user_id,action,created_at) VALUES(?,?,?)')
            .run(user?.id || null, action, new Date().toISOString());
    const list = (user) =>
        db
            .prepare('SELECT body FROM orders WHERE user_id=? ORDER BY created_at DESC')
            .all(user.id)
            .map((row) => JSON.parse(row.body));
    const chatHistory = (user) =>
        db
            .prepare(
                'SELECT message,reply,status,created_at FROM chat_records WHERE user_id=? ORDER BY id DESC LIMIT 20'
            )
            .all(user.id)
            .reverse();
    function saveChat(user, message, reply, status) {
        db.prepare(
            'INSERT INTO chat_records(user_id,message,reply,status,created_at) VALUES(?,?,?,?,?)'
        ).run(
            user?.id || null,
            message.slice(0, 2000),
            reply.slice(0, 6000),
            status,
            new Date().toISOString()
        );
    }
    function product(id, variant) {
        const base = rules.catalog.find((p) => p.id === id);
        if (!base || (variant && !base.variants?.options.some((v) => v.id === variant)))
            throw fail('A selected product or variant is unavailable. Refresh your cart.');
        return rules.productWithVariant(base, variant || undefined);
    }
    function line(input) {
        if (
            !input ||
            !Number.isSafeInteger(input.quantity) ||
            input.quantity < 1 ||
            input.quantity > 50
        )
            throw fail('Choose a quantity between 1 and 50.');
        let selected,
            allocations = [];
        if (input.buildParts) {
            const parts = {};
            for (const [key, name] of Object.entries(input.buildParts)) {
                const found = rules.pcParts[key]?.find((p) => p.name === name);
                if (!found)
                    throw fail('A build component is no longer available. Rebuild your PC.');
                parts[key] = found;
            }
            if (
                !['cpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling', 'gpu'].every(
                    (key) => parts[key]
                )
            )
                throw fail('Choose every build component.');
            const compatibility = rules.getCompatibilityMessages(parts);
            if (compatibility.errors.length) throw fail(compatibility.errors.join(' '));
            selected = {
                id: 'custom-build',
                name: 'Custom Bits and Bytes PC Build',
                image: 'images/products/legacy/custom-pc-build.jpg',
                specs: Object.values(parts)
                    .map((p) => p.name)
                    .join(', '),
                price: Object.values(parts).reduce((sum, p) => sum + p.price, 0),
            };
        } else {
            selected = product(input.productId || input.id?.split('::')[0], input.variantId);
            const reserve = (p) => {
                if (p.stockUnconfirmed || !Number.isSafeInteger(p.stock) || p.stock < 1)
                    throw fail(
                        'Availability needs confirmation for ' +
                            p.name +
                            '. Choose another option or contact the store.',
                        409
                    );
                allocations.push({ sku: p.id, limit: p.stock, quantity: input.quantity });
            };
            reserve(selected);
            if (input.configuration) {
                const config = input.configuration;
                const options = rules.productConfigurationOptions(selected);
                const extras = [];
                for (const group of ['upgrades', 'addons']) {
                    if (
                        !Array.isArray(config[group]) ||
                        new Set(config[group]).size !== config[group].length
                    )
                        throw fail('Invalid configuration options.');
                    for (const id of config[group]) {
                        const option = options[group].find((o) => o.id === id);
                        if (!option) throw fail('Unknown configuration option.');
                        extras.push(option);
                        if (group === 'addons') reserve(product(id));
                    }
                }
                const promo = options.promotions.find((p) => p.id === config.promotion);
                if (!promo || (promo.conditional && !extras.length))
                    throw fail('This configuration promotion requires an upgrade or add-on.');
                selected = {
                    ...selected,
                    name: selected.name + ' - Configured',
                    price:
                        selected.price + promo.price + extras.reduce((sum, p) => sum + p.price, 0),
                    specs:
                        selected.specs +
                        '; ' +
                        [promo.name, ...extras.map((p) => p.name)].join('; '),
                };
            }
        }
        if (input.price !== selected.price)
            throw fail(
                'A cart price or configuration has changed. Remove and re-add the affected item before checkout.',
                409
            );
        return {
            item: {
                id: selected.id,
                productId: input.productId || selected.baseProductId || selected.id,
                variantId: selected.variantId || '',
                name: selected.name,
                image: selected.image,
                specs: selected.specs,
                price: selected.price,
                quantity: input.quantity,
            },
            allocations,
        };
    }
    const text = (value, max = 200) =>
        typeof value === 'string' && value.length <= max ? value.trim() : '';
    db.exec(`INSERT OR IGNORE INTO redeemed_vouchers(user_id, code, order_id)
        SELECT user_id, UPPER(json_extract(body, '$.voucher.code')), id FROM orders
        WHERE json_extract(body, '$.voucher.code') IS NOT NULL`);
    function create(user, input) {
        if (!input || !/^BB-[A-F0-9]{16}$/.test(input.id))
            throw fail('Invalid order request identifier.');
        const prior = db
            .prepare('SELECT body FROM orders WHERE user_id=? AND request_id=?')
            .get(user.id, input.id);
        if (prior) return JSON.parse(prior.body); // A retried confirmation never creates a second order.
        if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50)
            throw fail('Your cart must contain 1 to 50 items.');
        const lines = input.items.map(line),
            items = lines.map((l) => l.item);
        const recipient = Object.fromEntries(
            ['firstName', 'middleName', 'surname', 'suffix'].map((k) => [
                k,
                text(input.recipient?.[k], 100),
            ])
        );
        const contact = {
            email: text(input.contact?.email, 254),
            phone: text(input.contact?.phone, 30),
        };
        if (
            !recipient.firstName ||
            !recipient.surname ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) ||
            !/^[+0-9() .-]{7,30}$/.test(contact.phone) ||
            contact.phone.replace(/\D/g, '').length < 7 ||
            contact.phone.replace(/\D/g, '').length > 15
        )
            throw fail('Complete your recipient and contact information.');
        const pickup = input.delivery?.method === 'pickup';
        const address = pickup
            ? {
                  country: 'Philippines',
                  province: 'Laguna',
                  city: 'Calamba City',
                  street: 'Sample collection point, Calamba City, Laguna, Philippines',
                  fictional: true,
              }
            : Object.fromEntries(
                  [
                      'street',
                      'lineTwo',
                      'barangay',
                      'city',
                      'province',
                      'postalCode',
                      'country',
                  ].map((k) => [k, text(input.address?.[k])])
              );
        if (
            !validContactPhone(contact.phone, address.country) ||
            !validPersonName(recipient.firstName) ||
            !validPersonName(recipient.surname)
        )
            throw fail(
                'Use a valid recipient name and phone number. Philippine mobiles require 11 digits starting with 09.'
            );
        if (
            !pickup &&
            (!shippingDestinations[address.country] || !validInternationalAddress(address))
        )
            throw fail('Complete a supported shipping address.');
        const service = pickup ? 'pickup' : input.delivery?.service;
        if (
            !['pickup', 'standard', 'express'].includes(service) ||
            (!pickup && service === 'pickup')
        )
            throw fail('Choose a delivery service.');
        const baseFee = pickup ? 0 : service === 'express' ? 300 : 150;
        const destination = shippingDestinations[address.country];
        const surcharge = pickup
            ? 0
            : service === 'express'
              ? destination.expressSurcharge
              : destination.surcharge;
        const delivery = {
            method: pickup ? 'pickup' : 'delivery',
            service,
            country: address.country,
            label: pickup
                ? 'Store pickup'
                : service === 'express'
                  ? 'Express delivery'
                  : 'Standard delivery',
            baseFee,
            surcharge,
            fee: baseFee + surcharge,
        };
        if (
            !['Cash on Delivery', 'Pay at pickup', 'GCash', 'Maya', 'Card Payment'].includes(
                input.paymentMethod
            ) ||
            (input.paymentMethod === 'Cash on Delivery' &&
                (pickup || address.country !== 'Philippines')) ||
            (input.paymentMethod === 'Pay at pickup' && !pickup)
        )
            throw fail('Choose a payment method available for this destination.');
        const subtotal = items.reduce((sum, p) => sum + p.price * p.quantity, 0);
        const voucher = rules.evaluateCartVoucher(items, input.voucher?.code || '');
        if (voucher.error) throw fail(voucher.error);
        const total = Math.round((subtotal - voucher.discount + delivery.fee) * 100) / 100;
        if (input.total !== total)
            throw fail('The order total changed. Review your cart and delivery option.', 409);
        const createdAt = new Date().toISOString();
        const order = {
            id: 'BB-' + crypto.randomBytes(8).toString('hex').toUpperCase(),
            accountEmail: user.email,
            items,
            recipient,
            contact,
            address,
            delivery,
            subtotal,
            discount: voucher.discount,
            voucher: voucher.discount ? { code: voucher.code, discount: voucher.discount } : null,
            total,
            paymentMethod: input.paymentMethod,
            paymentStatus:
                input.paymentMethod === 'Cash on Delivery'
                    ? 'Due on delivery'
                    : input.paymentMethod === 'Pay at pickup'
                      ? 'Due at pickup'
                      : 'Awaiting payment confirmation',
            paymentReference: '',
            sample: false,
            createdAt,
            events: [{ step: 0, time: createdAt }],
        };
        db.exec('BEGIN IMMEDIATE');
        try {
            const allocations = new Map();
            for (const allocation of lines.flatMap((l) => l.allocations)) {
                const current = allocations.get(allocation.sku);
                allocations.set(allocation.sku, {
                    ...allocation,
                    quantity: allocation.quantity + (current?.quantity || 0),
                });
            }
            for (const a of allocations.values()) {
                const reserved = db
                    .prepare(
                        'SELECT COALESCE(SUM(quantity),0) AS total FROM stock_reservations WHERE sku=?'
                    )
                    .get(a.sku).total;
                if (reserved + a.quantity > a.limit)
                    throw fail(
                        'Insufficient stock for a selected product. Reduce the quantity or choose another item.',
                        409
                    );
            }
            db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(
                order.id,
                user.id,
                input.id,
                JSON.stringify(order),
                createdAt
            );
            if (voucher.discount) {
                if (db.prepare('SELECT 1 FROM redeemed_vouchers WHERE user_id=? AND code=?').get(user.id, voucher.code))
                    throw fail('You have already used this promo code.', 409);
                db.prepare('INSERT INTO redeemed_vouchers VALUES(?,?,?)').run(user.id, voucher.code, order.id);
            }
            for (const a of allocations.values())
                db.prepare('INSERT INTO stock_reservations VALUES(?,?,?)').run(
                    order.id,
                    a.sku,
                    a.quantity
                );
            activity(user, 'order.created');
            db.exec('COMMIT');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
        return order;
    }
    const returns = (user) =>
        db
            .prepare('SELECT body FROM return_requests WHERE user_id=? ORDER BY created_at DESC')
            .all(user.id)
            .map((row) => JSON.parse(row.body));
    function requestReturn(user, input) {
        const row = db
            .prepare('SELECT body FROM orders WHERE id=? AND user_id=?')
            .get(text(input?.orderId, 100), user.id);
        if (!row) throw fail('Order not found.', 404);
        const order = JSON.parse(row.body);
        if (order.events.length !== 5 || order.paymentStatus !== 'Paid')
            throw fail('Returns require a delivered order with confirmed payment.');
        if (returns(user).some((r) => r.orderId === order.id && r.status !== 'Withdrawn'))
            throw fail('A return request already exists for this order.', 409);
        const reason = text(input.reason, 100),
            details = text(input.details, 1000);
        if (
            ![
                'Damaged or faulty item',
                'Wrong item received',
                'Missing item',
                'Changed my mind',
                'Other',
            ].includes(reason) ||
            details.length < 10
        )
            throw fail('Choose a reason and describe the issue in 10 to 1000 characters.');
        const request = {
            id: 'RR-' + crypto.randomBytes(8).toString('hex').toUpperCase(),
            orderId: order.id,
            accountEmail: user.email,
            reason,
            details,
            amount: order.total,
            status: 'Request recorded',
            createdAt: new Date().toISOString(),
        };
        db.prepare('INSERT INTO return_requests VALUES(?,?,?,?,?)').run(
            request.id,
            user.id,
            order.id,
            JSON.stringify(request),
            request.createdAt
        );
        activity(user, 'return.requested');
        return request;
    }
    function confirmPayment(user, input) {
        const id = input?.id;
        const reference = typeof input?.reference === 'string' ? input.reference.trim() : '';
        if (typeof id !== 'string' || reference.length < 3 || reference.length > 100)
            throw fail('Enter a receipt or payment reference of 3 to 100 characters.');
        db.exec('BEGIN IMMEDIATE');
        try {
            const row = db.prepare('SELECT body FROM orders WHERE id=?').get(id);
            if (!row) throw fail('Order not found.', 404);
            const order = JSON.parse(row.body);
            if (order.paymentStatus === 'Paid') {
                if (order.paymentReference !== reference)
                    throw fail('Payment was already confirmed. Refresh the order.', 409);
            } else {
                order.paymentStatus = 'Paid';
                order.paymentReference = reference;
                order.paymentConfirmedAt = new Date().toISOString();
                db.prepare('UPDATE orders SET body=? WHERE id=?').run(JSON.stringify(order), id);
                activity(user, 'owner.confirm-payment');
            }
            db.exec('COMMIT');
            return { id, paymentStatus: order.paymentStatus };
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    function advanceFulfillment(user, input) {
        const { id, step } = input || {};
        if (typeof id !== 'string' || !Number.isInteger(step) || step < 1 || step > 4)
            throw fail('Choose the next fulfillment status.');
        db.exec('BEGIN IMMEDIATE');
        try {
            const row = db.prepare('SELECT body FROM orders WHERE id=?').get(id);
            if (!row) throw fail('Order not found.', 404);
            const order = JSON.parse(row.body);
            if (step !== order.events.length || order.events.at(-1)?.step !== step - 1)
                throw fail('The status has changed. Refresh the orders page before updating.', 409);
            const status = require('./order-ui.cjs').fulfillmentStages(order)[step];
            order.events.push({ step, status, time: new Date().toISOString() });
            db.prepare('UPDATE orders SET body=? WHERE id=?').run(JSON.stringify(order), id);
            activity(user, 'owner.advance-order');
            db.exec('COMMIT');
            return { id, step, status };
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    function withdrawReturn(user, input) {
        const row = db
            .prepare('SELECT body FROM return_requests WHERE id=? AND user_id=?')
            .get(text(input?.id, 100), user.id);
        if (!row) throw fail('Return request not found.', 404);
        const request = JSON.parse(row.body);
        if (request.status !== 'Request recorded')
            throw fail('This return request cannot be withdrawn.', 409);
        request.status = 'Withdrawn';
        request.updatedAt = new Date().toISOString();
        db.prepare('UPDATE return_requests SET body=? WHERE id=?').run(
            JSON.stringify(request),
            request.id
        );
        activity(user, 'return.withdrawn');
        return request;
    }
    return {
        list,
        create,
        activity,
        saveChat,
        chatHistory,
        returns,
        requestReturn,
        withdrawReturn,
        advanceFulfillment,
        confirmPayment,
    };
}

module.exports = { createRecords, loadShopRules };
