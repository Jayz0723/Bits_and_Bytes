// Additional owner views reuse stored facts; no credentials are selected.
const { applyAvailableStock } = require('./inventory.cjs');
function initializeLists(db) {
    // Rebuild a read-only catalog mirror from checked-in product data at startup.
    const catalog = require('./records-service.cjs').loadShopRules().catalog;
    db.exec('CREATE TABLE IF NOT EXISTS catalog_records (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
    db.exec('BEGIN IMMEDIATE');
    try {
        db.exec('DELETE FROM catalog_records');
        const insert = db.prepare('INSERT INTO catalog_records VALUES(?,?)');
        for (const p of catalog) insert.run(p.id, JSON.stringify(p));
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }

    db.exec(`CREATE TABLE IF NOT EXISTS shopping_records (
    user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
    body TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(user_id,kind));`);
}

function saveSelection(db, user, body) {
    const invalid = () => {
        throw Object.assign(new Error('Invalid shopping selection.'), { status: 400 });
    };
    if (
        !body ||
        !['cart', 'wishlist', 'comparison'].includes(body.kind) ||
        !Array.isArray(body.items) ||
        body.items.length > 100
    )
        invalid();
    const items = body.items.map((item) => {
        if (!item || typeof item.id !== 'string' || item.id.length > 240 || !item.id.trim())
            invalid();
        const quantity = item.quantity ?? 1;
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) invalid();
        return {
            id: item.id,
            name: typeof item.name === 'string' ? item.name.slice(0, 240) : item.id,
            variant: typeof item.variant === 'string' ? item.variant.slice(0, 120) : '',
            quantity,
        };
    });
    db.prepare(
        `INSERT INTO shopping_records VALUES(?,?,?,?) ON CONFLICT(user_id,kind)
    DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at`
    ).run(user.id, body.kind, JSON.stringify(items), new Date().toISOString());
    return { saved: true };
}

function extraLists({ cell, date, money, escape }) {
    const orderView = (headers, row) => ({
        table: 'orders r JOIN users u ON u.id=r.user_id',
        select: 'r.id,r.body,r.created_at,u.email',
        search: 'r.id || r.body || u.email',
        sort: 'r.created_at DESC,r.id',
        headers,
        row: (r) => row(JSON.parse(r.body), r),
    });
    const lists = {
        sales: {
            table: `(SELECT o.id, o.created_at, u.email,
                json_extract(o.body, '$.total') AS total,
                COALESCE(json_extract(o.body, '$.delivery.fee'), 0) AS shipping,
                (SELECT json_extract(rr.body, '$.status') FROM return_requests rr
                 WHERE rr.order_id = o.id ORDER BY rr.created_at DESC, rr.rowid DESC LIMIT 1) AS return_status
                FROM orders o JOIN users u ON u.id = o.user_id
                WHERE json_extract(o.body, '$.paymentStatus') = 'Paid') r`,
            select: 'r.*',
            search: "r.id || ' ' || r.email",
            sort: 'r.created_at DESC, r.id',
            headers: ['Order / order date', 'Customer', 'Merchandise', 'Shipping', 'Total collected', 'Return status'],
            row: (r) => [
                r.id + '\n' + date(r.created_at), r.email, money(r.total - r.shipping),
                money(r.shipping), money(r.total), r.return_status || 'No return requested',
            ].map(cell).join(''),
        },
        catalog: {
            table: 'catalog_records r',
            select: 'r.id,r.body',
            search: 'r.body',
            sort: 'r.id',
            headers: [
                'Product',
                'Category / brand',
                'Listed price / available stock',
                'Specifications / colors',
            ],
            row: (r, inventory) => {
                const p = applyAvailableStock(JSON.parse(r.body), inventory);
                const options = p.variants?.options || [];
                const stockEditor = `<form class="stock-editor" data-product="${escape(p.id)}">
                    <label>Stock item
                        <select name="sku" aria-label="Stock item for ${escape(p.name)}">
                            ${options.length
                                ? options.map((v) => `<option value="${escape(p.id + '::' + v.id)}">${escape(v.name || v.id)} — ${escape(v.stock)} available</option>`).join('')
                                : `<option value="${escape(p.id)}">${escape(p.name)} — ${escape(p.stock)} available</option>`}
                        </select>
                    </label>
                    <label>Action
                        <select name="operation" aria-label="Stock action for ${escape(p.name)}">
                            <option value="add">Add stock</option><option value="remove">Remove stock</option>
                        </select>
                    </label>
                    <label>Quantity <input name="quantity" type="number" min="1" max="10000" step="1" value="1" required></label>
                    <button type="submit">Update stock</button><span role="status" aria-live="polite"></span>
                </form>`;
                return [
                    cell(p.name),
                    cell(p.type + ' / ' + p.brand),
                    `<td>${escape(money(p.price))} / ${p.stockUnconfirmed ? 'Check availability' : escape(p.stock) + ' available'} (<a href="/reservations?q=${encodeURIComponent(p.id)}">see reservations</a>)${stockEditor}</td>`,
                    cell((p.specs || 'Not recorded') +
                        '\n' +
                        (p.variants?.options || [])
                            .map(
                                (v) =>
                                    (v.name || v.id) +
                                    ' / ' +
                                    money(v.price ?? p.price) +
                                    ' / ' +
                                    (v.stockUnconfirmed ? 'Check availability' : v.stock + ' available')
                            )
                            .join('\n')),
                ]
                    .join('');
            },
        },
        payments: orderView(
            ['Order / customer', 'Method', 'Status / reference', 'Amount'],
            (o, r) =>
                [
                    o.id + ' / ' + r.email,
                    o.paymentMethod,
                    o.paymentStatus + ' / ' + (o.paymentReference || 'Not confirmed'),
                    money(o.total),
                ]
                    .map(cell)
                    .join('')
        ),
        deliveries: orderView(
            ['Order / customer', 'Delivery', 'Destination', 'Recorded progress'],
            (o, r) =>
                [
                    o.id + ' / ' + r.email,
                    o.delivery?.label || o.delivery?.method,
                    [o.address?.street, o.address?.city, o.address?.country]
                        .filter(Boolean)
                        .join(', '),
                    (o.events || []).map((e) => 'Step ' + e.step + ' — ' + date(e.time)).join('\n'),
                ]
                    .map(cell)
                    .join('')
        ),
        vouchers: orderView(['Order / customer', 'Code used', 'Discount', 'Date'], (o, r) =>
            [
                o.id + ' / ' + r.email,
                o.voucher?.code || 'None',
                money(o.discount || 0),
                date(o.createdAt),
            ]
                .map(cell)
                .join('')
        ),
        reservations: {
            table: 'stock_reservations r JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=o.user_id',
            select: 'r.order_id,r.sku,r.quantity,u.email,o.created_at',
            search: 'r.order_id || r.sku || u.email',
            sort: 'o.created_at DESC,r.sku',
            headers: ['Order', 'Customer', 'SKU', 'Reserved quantity'],
            row: (r) => [r.order_id, r.email, r.sku, r.quantity].map(cell).join(''),
        },
        sessions: {
            table: 'sessions r JOIN users u ON u.id=r.user_id',
            select: 'u.email,r.expires',
            search: 'u.email',
            sort: 'r.expires DESC',
            headers: ['Account', 'Expires', 'Status'],
            row: (r) =>
                [
                    r.email,
                    date(new Date(r.expires).toISOString()),
                    r.expires > Date.now() ? 'Active' : 'Expired',
                ]
                    .map(cell)
                    .join(''),
        },
        owners: {
            table: 'owner_accounts r JOIN users u ON u.id=r.user_id',
            select: 'u.id,u.name,u.email',
            search: 'u.name || u.email',
            sort: 'u.id',
            headers: ['ID', 'Name', 'Email'],
            row: (r) => [r.id, r.name, r.email].map(cell).join(''),
        },
        profiles: {
            table: 'users u LEFT JOIN profile_photos p ON p.user_id=u.id',
            select: "u.id,u.name,u.email,length(COALESCE(p.photo,'')) AS has_photo",
            search: 'u.name || u.email',
            sort: 'u.id',
            headers: ['Name', 'Email', 'Profile photo'],
            row: (r) =>
                cell(r.name) +
                cell(r.email) +
                (r.has_photo
                    ? '<td><a href="/api/owner-photo?id=' +
                      r.id +
                      '" target="_blank" rel="noopener">View photo</a></td>'
                    : cell('No photo')),
        },
    };
    return lists;
}

module.exports = { initializeLists, saveSelection, extraLists };
