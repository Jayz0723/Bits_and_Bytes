// The store server supplies available quantities keyed by the same SKU used at checkout.
function applyAvailableStock(product, available) {
    if (!available) return product;
    const variants = product.variants;
    if (!variants) return { ...product, stock: available[product.id] ?? product.stock };
    const options = variants.options.map((option) => ({
        ...option,
        stock: available[product.id + '::' + option.id] ?? option.stock,
    }));
    return {
        ...product,
        stock: available[product.id + '::' + variants.defaultId] ?? product.stock,
        variants: { ...variants, options },
    };
}

if (typeof module !== 'undefined') module.exports = { applyAvailableStock };

// A product tab can outlive the checkout that reserved its stock.
if (typeof window !== 'undefined') {
    async function refreshVisibleStock() {
        if (!globalThis.storeStock || !document.querySelector('#detailProductStock, #computerProductsGrid, #quickOrderPrice')) return;
        try {
            const response = await fetch('/api/stock', { cache: 'no-store' });
            if (!response.ok) return;
            const latest = await response.json();
            if (Object.keys(latest).some((sku) => latest[sku] !== globalThis.storeStock[sku]))
                location.reload();
        } catch {
            // Checkout still verifies availability when connectivity returns.
        }
    }
    window.addEventListener('focus', refreshVisibleStock);
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) refreshVisibleStock();
    });
    window.addEventListener('store-orders-change', refreshVisibleStock);
}
