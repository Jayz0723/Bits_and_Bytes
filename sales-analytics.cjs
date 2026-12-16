// Sales are grouped by the order's Philippine calendar date, not payment date.
const dayMs = 86400000;
const philippineDay = (value) => new Date(new Date(value).getTime() + 8 * 3600000).toISOString().slice(0, 10);

function salesWindow(days, now = new Date()) {
    const end = philippineDay(now);
    const start = new Date(Date.parse(end) - (days - 1) * dayMs).toISOString().slice(0, 10);
    return { start, end };
}

function summarizeSales(rows, start, end) {
    const daily = new Map();
    for (let time = Date.parse(start); time <= Date.parse(end); time += dayMs) {
        const date = new Date(time).toISOString().slice(0, 10);
        daily.set(date, { date, revenue: 0, orders: 0 });
    }
    const products = new Map();
    const methods = new Map();
    let revenue = 0, shipping = 0, count = 0, returns = 0;
    for (const row of rows) {
        const order = JSON.parse(row.body);
        const bucket = daily.get(philippineDay(row.created_at));
        if (!bucket || order.paymentStatus !== 'Paid') continue;
        const total = Number(order.total) || 0;
        revenue += total;
        shipping += Number(order.delivery?.fee) || 0;
        count++;
        if (row.return_status) returns++;
        bucket.revenue += total;
        bucket.orders++;
        const method = order.paymentMethod || 'Not recorded';
        methods.set(method, (methods.get(method) || 0) + total);
        for (const item of order.items || []) {
            const key = item.productId || item.id || item.name || 'Unknown item';
            const product = products.get(key) || { name: item.name || key, units: 0 };
            product.units += Number(item.quantity) || 0;
            products.set(key, product);
        }
    }
    return { daily: [...daily.values()], revenue, shipping, count, returns,
        average: count ? revenue / count : 0,
        products: [...products.values()].sort((a, b) => b.units - a.units).slice(0, 5),
        methods: [...methods].sort((a, b) => b[1] - a[1]) };
}

function renderSalesAnalytics(data, { escape, money }) {
    const compact = (n) => new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    function chart(field, title, currency, bars = false) {
        const points = data.daily;
        const max = Math.max(1, ...points.map((p) => p[field]));
        const x = (i) => 65 + i * 670 / Math.max(1, points.length - 1);
        const y = (n) => 220 - n / max * 180;
        const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[field])}`).join(' ');
        const labels = [0, Math.floor((points.length - 1) / 2), points.length - 1];
        return `<section class="sales-chart"><h2>${title}</h2>
            <svg viewBox="0 0 800 275" role="img" aria-label="${title}. Exact daily figures are available in the table below.">
                ${[0, 0.5, 1].map((fraction) => `<line x1="65" x2="735" y1="${y(max * fraction)}" y2="${y(max * fraction)}" class="chart-grid"/><text x="55" y="${y(max * fraction) + 5}" text-anchor="end">${currency ? '₱' : ''}${compact(max * fraction)}</text>`).join('')}
                ${bars ? points.map((p, i) => `<rect x="${x(i) - 670 / points.length * 0.3}" y="${y(p[field])}" width="${670 / points.length * 0.6}" height="${220 - y(p[field])}" class="chart-bar"><title>${p.date}: ${p[field]} orders</title></rect>`).join('')
                    : `<path d="${path} L735,220 L65,220 Z" class="chart-area"/><path d="${path}" class="chart-line"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[field])}" r="3" class="chart-point"><title>${p.date}: ${escape(money(p[field]))}</title></circle>`).join('')}`}
                ${labels.map((i) => `<text x="${x(i)}" y="250" text-anchor="middle">${points[i].date.slice(5)}</text>`).join('')}
            </svg></section>`;
    }
    const metric = (label, value) => `<div><span>${label}</span><strong>${escape(value)}</strong></div>`;
    return `<section class="sales-analytics" aria-label="Sales analysis">
        <div class="order-overview sales-metrics">
            ${metric('Paid order revenue', money(data.revenue))}
            ${metric('Merchandise after discounts', money(data.revenue - data.shipping))}
            ${metric('Shipping collected', money(data.shipping))}
            ${metric('Paid orders', data.count)}
            ${metric('Average paid order', money(data.average))}
            ${metric('Paid orders with return requests', data.returns)}
        </div>
        <p class="sales-note">Based on paid orders placed in the selected period, using Philippine dates. Revenue includes shipping and discounts. Refunds are not deducted; these figures do not represent profit.</p>
        ${!data.count ? '<p class="sales-empty">No paid orders match this period and search. The charts will update as payments are confirmed.</p>' : ''}
        <div class="sales-charts">${chart('revenue', 'Daily revenue', true)}${chart('orders', 'Daily paid orders', false, true)}</div>
        <div class="sales-charts"><section class="sales-chart"><h2>Top products by units sold</h2>${data.products.length ? data.products.map((p) => `<div class="sales-rank"><span>${escape(p.name)}</span><strong>${p.units} units</strong><meter min="0" max="${data.products[0].units || 1}" value="${p.units}">${p.units}</meter></div>`).join('') : '<p>No product sales in this period.</p>'}</section>
        <section class="sales-chart"><h2>Revenue by payment method</h2>${data.methods.length ? data.methods.map(([method, value]) => `<div class="sales-rank"><span>${escape(method)}</span><strong>${escape(money(value))}</strong><meter min="0" max="${data.revenue || 1}" value="${value}">${escape(money(value))}</meter></div>`).join('') : '<p>No confirmed payments in this period.</p>'}</section></div>
        <details class="sales-chart"><summary>View exact daily figures</summary><div class="record-table"><table><thead><tr><th scope="col">Date (Philippines)</th><th scope="col">Paid orders</th><th scope="col">Revenue</th></tr></thead><tbody>${data.daily.map((p) => `<tr><td>${p.date}</td><td>${p.orders}</td><td>${escape(money(p.revenue))}</td></tr>`).join('')}</tbody></table></div></details>
    </section>`;
}

module.exports = { salesWindow, summarizeSales, renderSalesAnalytics };
