const { salesWindow, summarizeSales, renderSalesAnalytics } = require('./sales-analytics.cjs');
const orderViews = require('./order-ui.cjs').orderUI;
const { extraLists } = require('./record-lists.cjs');
const { availableStock } = require('./inventory.cjs');
// Server-rendered record pages: customer data is queried only after owner authorization.
const escape = (value) =>
    String(value ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
const sections = {
    catalog: 'Catalog / colors',
    payments: 'Payments',
    deliveries: 'Deliveries',
    vouchers: 'Voucher usage',
    reservations: 'Reserved stock',
    profiles: 'Profiles',
    sessions: 'Sign-in sessions',
    owners: 'Owners',
    messages: 'Messages',
    orders: 'Orders',
    users: 'Users',
    addresses: 'Addresses',
    chats: 'Chats',
    returns: 'Returns',
    sales: 'Sales',
    activity: 'Activity',
};
const money = (value) =>
    new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(
        Number(value) || 0
    );
const date = (value) =>
    value
        ? new Date(value).toLocaleString('en-PH', {
              timeZone: 'Asia/Manila',
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : 'Not recorded';
const cell = (value) => `<td>${escape(value)}</td>`;
const detail = (label, value) =>
    `<div class="record-detail"><strong>${escape(label)}</strong><span>${escape(value)}</span></div>`;
const groups = {
    'Sales & fulfillment': [
        'orders',
        'payments',
        'deliveries',
        'returns',
        'sales',
        'vouchers',
        'reservations',
    ],
    'Customers & support': ['users', 'profiles', 'addresses', 'messages', 'chats'],
    'Catalog & shopping': ['catalog'],
    'Administration': ['activity', 'sessions', 'owners'],
};

function layout(title, content, user) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)} | Bits &amp; Bytes records</title><link rel="stylesheet" href="/css/admin-records.css?v=20261203"><script src="/js/admin-records.js?v=20261203" defer></script></head><body>
  <header><a class="brand" href="/admin">Bits <span>&amp;</span> Bytes <small>Store records</small></a><div><a href="/">Visit store ↗</a>${user ? '<button type="button" id="ownerSignOut">Sign out</button>' : ''}</div></header>
  <div class="admin-layout">${
      user
          ? `<nav aria-label="Record pages"><a href="/admin" ${title === 'Overview' ? 'aria-current="page"' : ''}>Overview</a>${Object.entries(
                groups
            )
                .map(
                    ([group, paths]) =>
                        `<div class="nav-section"><p>${group}</p>${paths.map((path) => `<a href="/${path}" ${title === sections[path] ? 'aria-current="page"' : ''}>${sections[path]}</a>`).join('')}</div>`
                )
                .join('')}</nav>`
          : ''
  }<main id="main">${
      user
          ? `<label class="mobile-record-nav">Go to record page<select id="recordPage"><option value="/admin" ${title === 'Overview' ? 'selected' : ''}>Overview</option>${Object.entries(
                groups
            )
                .map(
                    ([group, paths]) =>
                        `<optgroup label="${group}">${paths.map((path) => `<option value="/${path}" ${title === sections[path] ? 'selected' : ''}>${sections[path]}</option>`).join('')}</optgroup>`
                )
                .join('')}</select></label>`
          : ''
  }${content}</main></div><footer>Private store records · Times shown in Philippine time</footer></body></html>`;
}

function createAdminPages(db) {
    db.exec(
        'CREATE TABLE IF NOT EXISTS owner_accounts (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE)'
    );
    const isOwner = (user) =>
        Boolean(user && db.prepare('SELECT 1 FROM owner_accounts WHERE user_id=?').get(user.id));
    const orderPresentation = orderViews({ escape, money, date, detail });
    const definitions = {
        ...extraLists({ cell, date, money, escape }),
        messages: {
            table: 'support_messages r',
            select: 'r.id,r.name,r.email,r.topic,r.message,r.created_at,length(r.photo) AS has_photo',
            search: 'r.id || r.name || r.email || r.topic || r.message',
            sort: 'r.created_at DESC, r.id',
            headers: ['Reference / date', 'Customer', 'Topic / message', 'Attachment'],
            row: (r) =>
                cell(r.id + '\n' + date(r.created_at)) +
                cell(r.name + '\n' + r.email) +
                cell(r.topic + '\n' + r.message) +
                (r.has_photo
                    ? `<td><a href="/api/support-attachment?id=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">View photo ↗</a></td>`
                    : cell('No attachment')),
        },
        orders: {
            table: 'orders r JOIN users u ON u.id=r.user_id',
            select: 'r.*, u.name AS customer, u.email',
            search: 'r.id || r.body || u.email || u.name',
            sort: 'r.created_at DESC, r.id',
            headers: ['Order / date', 'Customer', 'Total / payment', 'Status'],
            row: orderPresentation.row,
        },
        users: {
            table: 'users r',
            select: "r.id,r.name,r.email,(SELECT MIN(created_at) FROM activity_records WHERE user_id=r.id AND action='account.registered') AS registered",
            search: 'r.name || r.email',
            sort: 'r.id DESC',
            headers: ['ID', 'Name', 'Email', 'Registered'],
            row: (r) => [r.id, r.name, r.email, date(r.registered)].map(cell).join(''),
        },
        addresses: {
            table: "address_books r JOIN users u ON u.id=r.user_id, json_each(r.body,'$.addresses') a",
            select: "u.email, u.name, a.value AS entry, json_extract(r.body,'$.defaultId') AS default_id",
            search: 'u.email || u.name || a.value',
            sort: 'u.id DESC, a.key',
            headers: ['Customer', 'Label', 'Recipient / phone', 'Address'],
            row: (r) => {
                const e = JSON.parse(r.entry);
                return [
                    r.name + '\n' + r.email,
                    e.label + (e.id === r.default_id ? ' · Default' : ''),
                    Object.values(e.recipient || {})
                        .filter(Boolean)
                        .join(' ') +
                        '\n' +
                        e.phone,
                    [
                        e.address?.street,
                        e.address?.lineTwo,
                        e.address?.barangay,
                        e.address?.city,
                        e.address?.province,
                        e.address?.postalCode,
                        e.address?.country,
                    ]
                        .filter(Boolean)
                        .join(', '),
                ]
                    .map(cell)
                    .join('');
            },
        },
        chats: {
            table: 'chat_records r LEFT JOIN users u ON u.id=r.user_id',
            select: 'r.*, u.email',
            search: "r.message || r.reply || COALESCE(u.email,'Guest')",
            sort: 'r.id DESC',
            headers: ['Date / customer', 'Question', 'Reply', 'Status'],
            row: (r) =>
                [
                    date(r.created_at) + '\n' + (r.email || 'Guest'),
                    r.message,
                    r.reply || 'No reply recorded',
                    r.status,
                ]
                    .map(cell)
                    .join(''),
        },
        returns: {
            table: 'return_requests r JOIN users u ON u.id=r.user_id',
            select: 'r.*, u.email',
            search: 'r.body || u.email',
            sort: 'r.created_at DESC, r.id',
            headers: ['Request / order', 'Customer', 'Reason / details', 'Amount / status'],
            row: (r) => {
                const v = JSON.parse(r.body);
                return [
                    v.id + '\n' + v.orderId + '\n' + date(v.createdAt),
                    r.email,
                    v.reason + '\n' + v.details,
                    money(v.amount) + '\n' + v.status,
                ]
                    .map(cell)
                    .join('');
            },
        },
        activity: {
            table: 'activity_records r LEFT JOIN users u ON u.id=r.user_id',
            select: 'r.id,r.action,r.created_at,u.email',
            search: "r.action || COALESCE(u.email,'System')",
            sort: 'r.id DESC',
            headers: ['ID', 'Date', 'Account', 'Action'],
            row: (r) =>
                [r.id, date(r.created_at), r.email || 'System / guest', r.action]
                    .map(cell)
                    .join(''),
        },
    };
    return function render(pathname, req, res, user) {
        const key = pathname.replace(/^\//, '').replace(/\/$/, '');
        if (key !== 'admin' && key !== 'list' && !Object.hasOwn(sections, key)) return false;
        const send = (status, title, body, owner) => {
            res.writeHead(status, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store, private',
                'X-Frame-Options': 'DENY',
                'Content-Security-Policy':
                    "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
            });
            res.end(req.method === 'HEAD' ? '' : layout(title, body, owner));
            return true;
        };
        if (!['GET', 'HEAD'].includes(req.method))
            return send(405, 'Method not allowed', '<h1>Use this page to view records.</h1>');
        if (!user)
            return send(
                401,
                'Owner sign in',
                `<section class="owner-login"><p class="eyebrow">Owner access</p><h1>Sign in to store records</h1><p>Use your approved owner account to view customer records.</p><form id="ownerLogin"><label>Email<input name="email" type="email" autocomplete="username" required maxlength="254"></label><label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label><button type="submit">Sign in</button><p id="ownerLoginStatus" role="alert"></p></form></section>`
            );
        if (!isOwner(user))
            return send(
                403,
                'Owner access required',
                '<section class="owner-login"><p class="eyebrow">Restricted page</p><h1>Owner access required</h1><p>Your account is signed in, but it cannot view customer records. Sign out to use the approved owner account.</p></section>',
                user
            );
        if (key === 'admin') {
            return send(
                200,
                'Overview',
                `<p class="eyebrow">Owner dashboard</p><h1>Store records</h1><p>View the records saved by your website. Select a section to search and inspect its entries.</p><div class="record-stats"><a href="/sales"><span>Revenue from paid orders</span><strong>${money(db.prepare("SELECT COALESCE(SUM(CAST(json_extract(body, '$.total') AS REAL)), 0) AS revenue FROM orders WHERE json_extract(body, '$.paymentStatus') = 'Paid'").get().revenue)}</strong><small>View sales →</small></a>${Object.entries(
                    definitions
                )
                    .map(
                        ([name, d]) =>
                            `<a href="/${name}"><span>${sections[name]}</span><strong>${db.prepare('SELECT COUNT(*) AS count FROM ' + d.table).get().count}</strong><small>View records →</small></a>`
                    )
                    .join(
                        ''
                    )}</div><p class="admin-note">Records are read-only here. Payment and delivery confirmations remain available through the host computer’s owner tools.</p>`,
                user
            );
        }
        const name = key === 'list' ? 'orders' : key,
            definition = definitions[name];
        const query = new URL(req.url, 'http://localhost').searchParams;
        const q = (query.get('q') || '').trim().slice(0, 200);
        const params = q ? ['%' + q.replace(/[\\%_]/g, '\\$&') + '%'] : [];
        const clauses = q ? [definition.search + " LIKE ? ESCAPE '\\'"] : [];
        const paymentOptions = [
            'Paid',
            'Awaiting payment confirmation',
            'Due on delivery',
            'Due at pickup',
        ];
        const payment =
            name === 'orders' && paymentOptions.includes(query.get('payment'))
                ? query.get('payment')
                : '';
        if (payment) {
            clauses.push("json_extract(r.body,'$.paymentStatus')=?");
            params.push(payment);
        }
        const days = [7, 30, 90].includes(Number(query.get('days'))) ? Number(query.get('days')) : 30;
        const period = salesWindow(days);
        if (name === 'sales') {
            clauses.push("date(r.created_at, '+8 hours') BETWEEN ? AND ?");
            params.push(period.start, period.end);
        }
        const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
        const sort =
            name === 'orders' && ['oldest', 'highest'].includes(query.get('sort'))
                ? query.get('sort')
                : 'newest';
        const orderBy =
            name === 'orders'
                ? sort === 'oldest'
                    ? 'r.created_at ASC,r.id'
                    : sort === 'highest'
                      ? "CAST(json_extract(r.body,'$.total') AS REAL) DESC,r.id"
                      : definition.sort
                : definition.sort;
        const total = db
            .prepare('SELECT COUNT(*) AS count FROM ' + definition.table + where)
            .get(...params).count;
        const pages = Math.max(1, Math.ceil(total / 25));
        const page = Math.min(pages, Math.max(1, Number.parseInt(query.get('page'), 10) || 1));
        const rows = db
            .prepare(
                'SELECT ' +
                    definition.select +
                    ' FROM ' +
                    definition.table +
                    where +
                    ' ORDER BY ' +
                    orderBy +
                    ' LIMIT 25 OFFSET ?'
            )
            .all(...params, (page - 1) * 25);
        const pageLink = (n) =>
            '/' +
            name +
            '?' +
            new URLSearchParams({
                q,
                ...(payment ? { payment } : {}),
                ...(name === 'sales' ? { days: String(days) } : {}),
                ...(name === 'orders' ? { sort } : {}),
                page: String(n),
            });
        const inventory = name === 'catalog' ? availableStock(db) : null;
        const summary = name === 'sales'
            ? renderSalesAnalytics(summarizeSales(db.prepare(
                `SELECT r.created_at, r.return_status, (SELECT body FROM orders WHERE id=r.id) AS body
                 FROM ${definition.table}${where}`
            ).all(...params), period.start, period.end), { escape, money })
            : '';
        const table = summary + (rows.length
            ? `${name === 'orders' ? '' : '<p class="table-hint">On smaller screens, swipe the table sideways to see every column.</p>'}<div class="record-table ${name === 'orders' ? 'orders-table' : ''}" tabindex="0" role="region" aria-label="${sections[name]} records, scroll horizontally"><table><caption>${total} matching record${total === 1 ? '' : 's'} · Page ${page} of ${pages}</caption><thead><tr>${definition.headers.map((h) => `<th scope="col">${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => (name === 'orders' ? orderPresentation.row(r) : `<tr>${definition.row(r, inventory)}</tr>`)).join('')}</tbody></table></div>`
            : '<div class="record-empty"><h2>No records found</h2><p>' +
              (q || payment
                  ? 'Try a different search or clear the filters.'
                  : 'Records will appear here when customers use this feature.') +
              '</p></div>');
        return send(
            200,
            sections[name],
            `<p class="eyebrow">Store database</p><div class="record-heading"><div><h1>${sections[name]}</h1><p>${name === 'orders' ? 'Review customer purchases, payment status and recorded delivery progress.' : 'Search and review the records saved by your store.'}</p></div><button type="button" class="refresh-records" id="refreshRecords">Refresh records</button></div>${name === 'orders' ? orderPresentation.overview(db) : ''}<form class="record-search" method="get" action="/${name}"><label for="recordQuery">Search ${sections[name].toLowerCase()}</label><div><input id="recordQuery" name="q" type="search" value="${escape(q)}" maxlength="200" placeholder="Search these records">${name === 'orders' ? `<label>Payment status<select name="payment"><option value="">All payment statuses</option>${paymentOptions.map((p) => `<option ${payment === p ? 'selected' : ''}>${escape(p)}</option>`).join('')}</select></label><label>Sort by<select name="sort"><option value="newest" ${sort === 'newest' ? 'selected' : ''}>Newest first</option><option value="oldest" ${sort === 'oldest' ? 'selected' : ''}>Oldest first</option><option value="highest" ${sort === 'highest' ? 'selected' : ''}>Highest total</option></select></label>` : ''}${name === 'sales' ? `<label>Period<select name="days">${[7, 30, 90].map((n) => `<option value="${n}" ${days === n ? 'selected' : ''}>Last ${n} days</option>`).join('')}</select></label>` : ''}<button>Search</button><a href="/${name}">Clear filters</a></div></form>${table}<div class="record-pagination">${page > 1 ? `<a href="${escape(pageLink(page - 1))}">← Previous</a>` : '<span></span>'}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${escape(pageLink(page + 1))}">Next →</a>` : '<span></span>'}</div>`,
            user
        );
    };
}

module.exports = { createAdminPages };
