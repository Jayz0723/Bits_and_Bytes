// Login uses the existing server session; no customer data is embedded in this script.
const form = document.getElementById('ownerLogin');
form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = document.getElementById('ownerLoginStatus');
    button.disabled = true;
    status.textContent = 'Signing in…';
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: form.elements.email.value,
                password: form.elements.password.value,
            }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Sign-in failed.');
        location.reload();
    } catch (error) {
        status.textContent = error.message || 'Cannot connect to the store.';
        button.disabled = false;
    }
});
document.getElementById('ownerSignOut')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        const response = await fetch('/api/logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
        if (!response.ok) throw new Error('Sign-out failed');
        location.reload();
    } catch {
        button.disabled = false;
        button.textContent = 'Retry sign out';
    }
});

// Navigation and refresh preserve the server-side authorization checks.
document.getElementById('recordPage')?.addEventListener('change', (event) => {
    location.assign(event.target.value);
});
document.getElementById('refreshRecords')?.addEventListener('click', () => location.reload());

document.querySelectorAll('.stock-editor').forEach((editor) => {
    editor.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!editor.reportValidity()) return;
        const button = editor.querySelector('button');
        const message = editor.querySelector('[role="status"]');
        button.disabled = true;
        message.textContent = 'Saving…';
        try {
            const response = await fetch('/api/owner-stock', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sku: editor.elements.sku.value,
                    operation: editor.elements.operation.value,
                    quantity: Number(editor.elements.quantity.value),
                }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Could not update stock.');
            location.reload();
        } catch (error) {
            message.textContent = error.message || 'Could not connect to the store.';
            button.disabled = false;
        }
    });
});

document.querySelectorAll('.shipment-editor, .payment-editor').forEach((editor) => {
    editor.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = editor.querySelector('button');
        const message = editor.querySelector('[role="status"]');
        button.disabled = true;
        message.textContent = 'Saving…';
        try {
            const payment = editor.classList.contains('payment-editor');
            const update = payment
                ? { reference: editor.elements.reference.value.trim() }
                : { step: Number(editor.elements.step.value) };
            const response = await fetch(payment ? '/api/order-payment' : '/api/order-fulfillment', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: editor.dataset.order, ...update }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Could not update the status.');
            location.reload();
        } catch (error) {
            message.textContent = error.message;
            button.disabled = false;
        }
    });
});
