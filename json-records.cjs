const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { availableStock, applyAvailableStock } = require('./inventory.cjs');

// Only export business fields. Credentials, cookies and image uploads stay private.
const lists = {
    users: ['users', 'SELECT id, name, email FROM users ORDER BY id'],
    orders: ['orders', 'SELECT body FROM orders ORDER BY rowid'],
    addresses: ['address_books', 'SELECT user_id, body FROM address_books ORDER BY user_id'],
    chats: [
        'chat_records',
        'SELECT id, user_id, message, reply, status, created_at FROM chat_records ORDER BY id',
    ],
    activity: [
        'activity_records',
        'SELECT id, user_id, action, created_at FROM activity_records ORDER BY id',
    ],
    support: [
        'support_messages',
        'SELECT id, user_id, name, email, topic, message, created_at FROM support_messages ORDER BY rowid',
    ],
    returns: ['return_requests', 'SELECT body FROM return_requests ORDER BY rowid'],
    reservations: [
        'stock_reservations',
        'SELECT order_id, sku, quantity FROM stock_reservations ORDER BY rowid',
    ],
    catalog: ['catalog_records', 'SELECT body FROM catalog_records ORDER BY rowid'],
    shopping: [
        'shopping_records',
        'SELECT user_id, kind, body, updated_at FROM shopping_records ORDER BY user_id, kind',
    ],
};

function unpack(row) {
    const { body, ...fields } = row;
    if (body === undefined) return fields;
    const value = JSON.parse(body);
    return Array.isArray(value) ? { ...fields, items: value } : { ...value, ...fields };
}

function saveList(folder, name, rows) {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const target = path.join(folder, name + '.json');
    const temp = target + '.' + randomUUID() + '.tmp';
    try {
        fs.writeFileSync(temp, JSON.stringify(rows, null, 4) + '\n', { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, target);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}

function attachJsonRecords(server, db, databaseFile) {
    if (databaseFile === ':memory:') return () => {};
    const { dir, name } = path.parse(path.resolve(databaseFile));
    const folder = path.join(dir, name === 'store' ? 'json' : name + '-json');
    // Temporary flags roll back with failed orders and never change the database schema.
    db.exec('CREATE TEMP TABLE pending_exports (name TEXT PRIMARY KEY)');
    for (const [key, [table]] of Object.entries(lists)) {
        for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
            db.exec(`CREATE TEMP TRIGGER export_${key}_${event} AFTER ${event} ON main.${table}
        BEGIN INSERT OR IGNORE INTO pending_exports VALUES ('${key}'); END`);
        }
    }
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
        db.exec(`CREATE TEMP TRIGGER export_inventory_${event} AFTER ${event} ON main.inventory_stock
        BEGIN INSERT OR IGNORE INTO pending_exports VALUES ('catalog'); END`);
    }
    const version = db.prepare('PRAGMA data_version');
    const pending = db.prepare('SELECT name FROM pending_exports');
    const done = db.prepare('DELETE FROM pending_exports WHERE name = ?');
    let lastVersion;
    function refresh() {
        // Changes made by the Python owner tools are visible through data_version.
        const current = version.get().data_version;
        if (lastVersion !== current) {
            const mark = db.prepare('INSERT OR IGNORE INTO pending_exports VALUES (?)');
            for (const key of Object.keys(lists)) mark.run(key);
            lastVersion = current;
        }
        const keys = new Set(pending.all().map((row) => row.name));
        if (keys.has('reservations')) {
            db.prepare("INSERT OR IGNORE INTO pending_exports VALUES ('catalog')").run();
            keys.add('catalog');
        }
        for (const key of keys) {
            try {
                let rows = db.prepare(lists[key][1]).all().map(unpack);
                if (key === 'catalog') {
                    const inventory = availableStock(db);
                    rows = rows.map((p) => applyAvailableStock(p, inventory));
                }
                saveList(folder, key, rows);
                done.run(key);
            } catch (error) {
                // A locked file must not make a committed checkout look unsuccessful.
                console.warn(
                    `Could not refresh ${key}.json (${error.code || 'invalid record'}). Will retry.`
                );
            }
        }
    }
    server.once('listening', () => {
        refresh();
        const timer = setInterval(refresh, 5000);
        timer.unref();
        server.once('close', () => clearInterval(timer));
    });
    return refresh;
}

module.exports = { attachJsonRecords };
