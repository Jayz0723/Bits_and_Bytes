function validateStoreFields() {
    const phone = document.getElementById('checkoutPhone');
    const country =
        typeof selectedFulfillment === 'function' &&
        document.querySelector('[name=fulfillmentMethod]') &&
        selectedFulfillment() === 'pickup'
            ? 'Philippines'
            : document.getElementById('countryRegion')?.value || 'Philippines';
    if (phone) {
        phone.inputMode = country === 'Philippines' ? 'numeric' : 'tel';
        phone.maxLength = country === 'Philippines' ? 11 : 30;
        phone.placeholder = country === 'Philippines' ? '09171234567' : 'Include country code';
        phone.pattern = country === 'Philippines' ? '09[0-9]{9}' : '[+0-9 ]{7,30}';
        phone.setCustomValidity(
            phone.value && !validContactPhone(phone.value, country)
                ? country === 'Philippines'
                    ? 'Enter exactly 11 digits starting with 09.'
                    : 'Enter a valid international phone number.'
                : ''
        );
    }
    for (const id of [
        'checkoutFirstName',
        'checkoutSurname',
        'checkoutMiddleName',
        'cardholderName',
    ]) {
        const field = document.getElementById(id);
        if (!field) continue;
        field.maxLength = 100;
        field.setCustomValidity(
            field.value && !validPersonName(field.value)
                ? 'Use letters, spaces, hyphens or apostrophes for the name.'
                : ''
        );
    }
    const card = document.getElementById('cardNumber');
    if (card)
        card.setCustomValidity(
            card.value && card.value.replace(/\s/g, '') !== '4242424242424242'
                ? 'Use the test card number 4242 4242 4242 4242 only.'
                : ''
        );
    const expiry = document.getElementById('cardExpiry');
    if (expiry) {
        const m = expiry.value.match(/^(0[1-9]|1[0-2]) \/ (\d{2})$/);
        const now = new Date();
        expiry.setCustomValidity(
            expiry.value && (!m || new Date(2000 + Number(m[2]), Number(m[1]), 1) <= now)
                ? 'Enter a future expiry date in MM / YY format.'
                : ''
        );
    }
    const cvv = document.getElementById('cardSecurityCode');
    if (cvv)
        cvv.setCustomValidity(
            cvv.value && cvv.value !== '123' ? 'Use test security code 123 only.' : ''
        );
}

document.addEventListener('input', (event) => {
    if (
        event.target.id === 'checkoutPhone' &&
        (document.getElementById('countryRegion')?.value || 'Philippines') === 'Philippines'
    )
        event.target.value = event.target.value.replace(/\D/g, '').slice(0, 11);
    validateStoreFields();
});
document.addEventListener('change', validateStoreFields);
document.addEventListener(
    'submit',
    (event) => {
        validateStoreFields();
        if (!event.target.reportValidity()) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    },
    true
);
window.addEventListener('store-destination-change', validateStoreFields);
validateStoreFields();
