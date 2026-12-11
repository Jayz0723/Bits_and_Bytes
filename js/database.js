// Served pages use SQLite through same-origin API calls. File previews keep their local mode.
const storeDatabase = {
    enabled: ['http:', 'https:'].includes(location.protocol),
    user: null,
    orders: [],
    returns: [],
    book: { addresses: [], defaultId: '', revision: 0 },
    async request(url, method = 'GET', body) {
        const response = await fetch(url, {
            method,
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const result = await response.json();
        if (!response.ok) {
            if (result.book) {
                this.book = result.book;
                window.dispatchEvent(new Event('store-addressbook-change'));
            }
            if (response.status === 401 && url !== '/api/login') {
                this.user = null;
                this.orders = [];
                this.returns = [];
                this.book = { addresses: [], defaultId: '', revision: 0 };
                window.dispatchEvent(new Event('store-account-change'));
            }
            throw new Error(result.error || 'Could not connect to the account database.');
        }
        return result;
    },
    async authenticate(url, body) {
        const result = await this.request(url, 'POST', body);
        this.user = result.user;
        this.book = result.book;
        this.orders = result.orders || [];
        this.returns = result.returns || [];
        window.dispatchEvent(new Event('store-account-change'));
    },
    async saveReturn(body, method = 'POST') {
        const owner = this.user?.email;
        const result = await this.request('/api/returns', method, body);
        if (this.user?.email !== owner)
            throw new Error('Your account changed. Sign in again to review the saved request.');
        this.returns = [result.request, ...this.returns.filter((r) => r.id !== result.request.id)];
        return result.request;
    },
    async saveOrder(order) {
        const owner = this.user?.email;
        const result = await this.request('/api/orders', 'POST', order);
        if (this.user?.email !== owner)
            throw new Error(
                'Your account changed. Sign in to the ordering account to view the saved order.'
            );
        this.orders = [result.order, ...this.orders.filter((item) => item.id !== result.order.id)];
        window.dispatchEvent(new Event('store-orders-change'));
        return result.order;
    },
    async refreshOrders() {
        if (!this.user) return;
        const owner = this.user.email;
        const result = await this.request('/api/orders');
        if (this.user?.email !== owner) return;
        this.orders = result.orders;
        this.returns = result.returns || [];
        window.dispatchEvent(new Event('store-orders-change'));
    },
    async saveBook(book) {
        const result = await this.request('/api/addresses', 'PUT', book);
        this.book = result.book;
        window.dispatchEvent(new Event('store-addressbook-change'));
    },
    async signOut() {
        await this.authenticate('/api/logout', {});
    },
    async updateName(name) {
        const result = await this.request('/api/profile', 'PATCH', { name });
        this.user = result.user;
        window.dispatchEvent(new Event('store-account-change'));
    },
    async updateAvatar(avatar) {
        const result = await this.request('/api/profile', 'PATCH', { avatar });
        this.user = result.user;
        window.dispatchEvent(new Event('store-account-change'));
    },
};
storeDatabase.ready = storeDatabase.enabled
    ? storeDatabase
          .request('/api/session')
          .then((result) => {
              storeDatabase.user = result.user;
              storeDatabase.book = result.book;
              storeDatabase.orders = result.orders || [];
              storeDatabase.returns = result.returns || [];
              window.dispatchEvent(new Event('store-account-change'));
          })
          .catch(() => {
              const notify = () => {
                  const status = document.createElement('p');
                  status.className = 'currency-notice';
                  status.setAttribute('role', 'alert');
                  status.textContent =
                      'Account database unavailable. Start the store server and reload.';
                  document.querySelector('main')?.prepend(status);
              };
              if (document.readyState === 'loading')
                  document.addEventListener('DOMContentLoaded', notify);
              else notify();
          })
    : Promise.resolve();

// Refresh shared orders when returning to this device/tab.
window.addEventListener('focus', () => {
    if (storeDatabase.enabled) storeDatabase.refreshOrders().catch(() => {});
});
// randomUUID is restricted on plain HTTP LAN addresses; getRandomValues remains secure.
if (typeof crypto.randomUUID !== 'function') {
    crypto.randomUUID = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('');
        return [
            hex.slice(0, 8),
            hex.slice(8, 12),
            hex.slice(12, 16),
            hex.slice(16, 20),
            hex.slice(20),
        ].join('-');
    };
}

// Owner-visible snapshots of explicit signed-in shopping changes, never payment totals.
let selectionQueue = Promise.resolve();

function recordShoppingSelection(kind, items) {
    if (!storeDatabase.enabled || !storeDatabase.user) return;
    const owner = storeDatabase.user.email;
    const clean = items.slice(0, 100).map((item) =>
        typeof item === 'string'
            ? { id: item }
            : {
                  id: item.id,
                  name: item.name,
                  variant: item.variantId || item.variant || '',
                  quantity: item.quantity || 1,
              }
    );
    selectionQueue = selectionQueue
        .then(async () => {
            if (storeDatabase.user?.email !== owner) return;
            await storeDatabase.request('/api/shopping-selection', 'PUT', { kind, items: clean });
        })
        .catch(() => {
            console.warn(
                'Shopping snapshot was not saved; your local selection is still available.'
            );
        });
}
