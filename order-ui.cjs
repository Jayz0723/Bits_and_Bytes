// Presentation only: payment and fulfillment facts come from saved orders.
function fulfillmentStages(order) {
    return order.delivery?.method === 'pickup'
        ? ['Order recorded', 'Preparing items', 'Ready for collection', 'Collection arranged', 'Collected']
        : ['Order recorded', 'Preparing items', 'Dispatched', 'Out for delivery', 'Delivered'];
}

function orderUI({ escape: e, money, date, detail }) {
    const badge = (text, good = false) =>
        `<span class="status-badge ${good ? 'is-good' : 'is-pending'}">${e(text)}</span>`;
    function row(r) {
        const o = JSON.parse(r.body),
            pickup = o.delivery?.method === 'pickup';
        const stages = fulfillmentStages(o);
        const step = o.events?.at(-1)?.step || 0;
        const next = step + 1;
        const editor = next < stages.length ? `<form class="shipment-editor" data-order="${e(o.id)}">
            <label>${pickup ? 'Pickup' : 'Shipment'} status
                <select name="step" required>
                    ${stages.map((stage, index) => {
                        if (index === step) return `<option selected value="">${e(stage)} (current)</option>`;
                        return `<option value="${index}" ${index === next ? '' : 'disabled'}>${e(stage)}</option>`;
                    }).join('')}
                </select>
            </label>
            <button type="submit">Save status</button>
            <span role="status"></span>
        </form>` : '';
        return `<tr class="order-main">
      <td data-label="Order"><strong class="order-reference">${e(o.id)}</strong><small>${e(date(o.createdAt))}</small></td>
      <td data-label="Customer"><strong>${e(r.customer)}</strong><small>${e(r.email)}</small></td>
      <td data-label="Total"><strong class="order-total">${money(o.total)}</strong><small>${e(o.paymentMethod)}</small></td>
      <td data-label="Status">${badge(o.paymentStatus, o.paymentStatus === 'Paid')}
      ${o.paymentStatus === 'Paid' ? '' : `<form class="payment-editor" data-order="${e(o.id)}">
          <label>Receipt or payment reference <input name="reference" required minlength="3" maxlength="100"></label>
          <button type="submit">Confirm payment received</button><span role="status"></span>
      </form>`}
      ${editor || `<small>${e(stages[step])}</small>`}</td>
    </tr><tr class="order-expanded"><td colspan="4"><details class="order-details"><summary>View details <span>${o.items.reduce((n, i) => n + i.quantity, 0)} item(s) · ${pickup ? 'Store pickup' : 'Delivery'}</span></summary>
      <div class="order-detail-grid"><section><h2>Items &amp; totals</h2>${o.items.map((i) => detail(`${i.quantity} × ${i.name}`, money(i.price * i.quantity))).join('')}
      ${detail('Subtotal', money(o.subtotal ?? o.items.reduce((n, i) => n + i.price * i.quantity, 0)))}${detail('Discount', money(o.discount || 0))}${detail('Shipping', o.delivery?.fee == null ? 'Not recorded' : money(o.delivery.fee))}${detail('Order total', money(o.total))}</section>
      <section><h2>${pickup ? 'Pickup & contact' : 'Delivery & contact'}</h2>${detail(
          'Recipient',
          Object.values(o.recipient || {})
              .filter(Boolean)
              .join(' ') || r.customer
      )}${detail('Address', [o.address?.street, o.address?.lineTwo, o.address?.barangay, o.address?.city, o.address?.province, o.address?.postalCode, o.address?.country].filter(Boolean).join(', ') || 'Not recorded')}${detail('Phone', o.contact?.phone || 'Not recorded')}${detail('Service', o.delivery?.label || o.delivery?.method || 'Not recorded')}${detail('Payment reference', o.paymentReference || 'Not confirmed')}</section></div>
      <section class="order-timeline"><h2>Fulfillment timeline</h2><ol>${stages.map((stage, index) => {
          const event = o.events?.find((entry) => entry.step === index);
          return `<li><strong>${e(stage)}</strong><span>${event ? e(date(event.time)) : 'Pending'}</span></li>`;
      }).join('')}</ol></section>
      </details></td></tr>`;
    }
    function overview(db) {
        const stats = db
            .prepare(
                `SELECT COUNT(*) total, SUM(CASE WHEN json_extract(body,'$.paymentStatus')='Paid' THEN 1 ELSE 0 END) paid, SUM(CASE WHEN json_extract(body,'$.paymentStatus')='Awaiting payment confirmation' THEN 1 ELSE 0 END) pending FROM orders`
            )
            .get();
        return `<div class="order-overview" aria-label="All orders overview"><div><span>Total orders</span><strong>${stats.total}</strong></div><div><span>Awaiting payment confirmation</span><strong>${stats.pending || 0}</strong></div><div><span>Confirmed paid orders</span><strong>${stats.paid || 0}</strong></div></div>`;
    }
    return { row, overview };
}

module.exports = { orderUI, fulfillmentStages };
