// Interactive address suggestions. Missing geocoder fields must be completed manually.
(() => {
    const preview = document.getElementById('deliveryGoogleMap');
    if (!preview || !window.L) return;
    const container = document.createElement('div');
    container.id = 'deliveryClickMap';
    container.setAttribute('aria-label', 'Select delivery location on map');
    preview.replaceWith(container);
    const status = document.getElementById('deliveryMapCaption');
    const map = L.map(container, { scrollWheelZoom: false }).setView([14.2119, 121.1653], 12);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    let marker,
        sequence = 0,
        applying = false;
    const centerButton = document.createElement('button');
    centerButton.type = 'button';
    centerButton.className = 'button secondary';
    centerButton.textContent = 'Use map centre';
    container.after(centerButton);
    status.textContent =
        'Click a location, or move the map and use its centre. Check all address suggestions before continuing.';
    tiles.on('tileerror', () => {
        status.textContent = 'Map tiles could not load. You can still enter your address manually.';
    });
    new ResizeObserver(() => map.invalidateSize()).observe(container);
    const choose = (id, value) => {
        const field = document.getElementById(id);
        if (value && ![...field.options].some((o) => o.value === value)) {
            const o = new Option(value, value);
            o.dataset.external = 'true';
            field.add(o);
        }
        field.disabled = false;
        field.value = value || '';
        field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const findName = (value, options) => {
        const normalize = (s) =>
            s
                .toLowerCase()
                .replace(/\b(city|province|of)\b/g, '')
                .replace(/[^a-z]/g, '');
        return options.find((o) => normalize(o) === normalize(value)) || value;
    };
    async function pick(latlng) {
        if (selectedFulfillment() === 'pickup') {
            status.textContent =
                'This is the fictional pickup point. Choose delivery to select a shipping address.';
            return;
        }
        const token = ++sequence;
        status.textContent = 'Looking up the selected address…';
        if (!marker) marker = L.marker(latlng).addTo(map);
        else marker.setLatLng(latlng);
        try {
            const response = await fetch(
                '/api/map-reverse?lat=' + latlng.lat + '&lng=' + latlng.lng,
                { credentials: 'same-origin', signal: AbortSignal.timeout(8000) }
            );
            const result = await response.json();
            if (token !== sequence) return;
            if (!response.ok) throw Error(result.error || 'Address lookup failed.');
            const p = result.properties;
            if (!p)
                throw Error(
                    'No address found at this point. Try a nearby street or enter the address manually.'
                );
            const country = Object.keys(shippingDestinations).find(
                (c) =>
                    shippingDestinations[c].code === String(p.countrycode || '').toUpperCase() ||
                    c === p.country
            );
            if (!country) throw Error('This location is outside the supported delivery countries.');
            applying = true;
            choose('countryRegion', country);
            let province = p.county || p.state || '',
                city = p.city || p.town || p.village || '',
                barangay = p.locality || p.neighbourhood || p.district || '';
            if (country === 'Philippines') {
                province = findName(province, Object.keys(philippineAddresses));
                choose('provinceSelect', province);
                city = findName(city, Object.keys(philippineAddresses[province] || {}));
                choose('citySelect', city);
                if (barangay) {
                    choose('barangaySelect', '__other__');
                    document.getElementById('otherBarangay').value = barangay;
                } else choose('barangaySelect', '');
            } else {
                document.getElementById('internationalRegion').value = province;
                document.getElementById('internationalCity').value = city;
            }
            document.getElementById('streetAddress').value = [
                p.housenumber,
                p.street || (p.type === 'street' ? p.name : ''),
            ]
                .filter(Boolean)
                .join(' ');
            // Do not reuse a previous postcode or invent one when the provider omits it.
            document.getElementById('postalCode').value = p.postcode || '';
            document.getElementById('deliveryGoogleMapLink').href =
                'https://www.google.com/maps/search/?api=1&query=' + latlng.lat + ',' + latlng.lng;
            window.dispatchEvent(new Event('store-destination-change'));
            status.textContent =
                'Address suggestions filled from OpenStreetMap / Photon. Check the street, barangay, city, province and ZIP; complete any blanks before continuing.';
        } catch (error) {
            if (token === sequence)
                status.textContent = error.message + ' Your existing address was kept.';
        } finally {
            applying = false;
        }
    }
    map.on('click', (event) => pick(event.latlng));
    centerButton.addEventListener('click', () => pick(map.getCenter()));
    document.getElementById('deliveryCheckoutForm').addEventListener('input', () => {
        if (!applying) sequence++;
    });
    document.getElementById('deliveryCheckoutForm').addEventListener('change', () => {
        if (!applying) sequence++;
    });
    document.querySelectorAll('[name=fulfillmentMethod]').forEach((input) =>
        input.addEventListener('change', () => {
            if (selectedFulfillment() === 'pickup') {
                map.setView([storePickupLocation.lat, storePickupLocation.lng], 15);
                if (!marker)
                    marker = L.marker([storePickupLocation.lat, storePickupLocation.lng]).addTo(
                        map
                    );
                else marker.setLatLng([storePickupLocation.lat, storePickupLocation.lng]);
                status.textContent = 'Fictional collection point; not an operating store.';
            }
        })
    );
})();
