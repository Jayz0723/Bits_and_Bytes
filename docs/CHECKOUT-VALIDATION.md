# Checkout validation and map selection

Philippine mobile numbers require exactly 11 digits starting with 09. International destinations retain a separate 7–15 digit phone check. Required recipient names, email, street, city, region and country-specific postal formats are checked before checkout; Philippine addresses also require a barangay. Server order/address endpoints independently validate the submitted fields. These checks validate completeness and format, not real-world identity or guaranteed deliverability.

The interactive Leaflet map uses OpenStreetMap tiles and the existing Photon reverse-geocoding endpoint. Google Maps remains available through the external link. Click a point or pan and press Use map centre. The picker fills available address components and clears missing fields, including ZIP, rather than retaining stale information. Customers must review and complete the suggestions. Provider coverage and accuracy vary. Failed lookups retain the existing address; manual entry remains available. Map interactions cannot confirm an address or submit an order on their own.

Card fields are a test layout only: use 4242 4242 4242 4242, a future expiry and security code 123. Never enter a real card. Test fields are excluded from order requests and SQLite. Card orders remain Awaiting payment confirmation; no payment provider is connected.

The Catalog / colors and shopping snapshot lists already use SQLite (`catalog_records` and `shopping_records`). No second database is needed. Snapshots represent signed-in selections, not orders.

The About page was restored to its pre-redesign layout. The fictional Google-style review layout is isolated at `/pages/review-preview.html`, visibly labeled and excluded from genuine customer feedback.

Checks: `node tests/check-checkout-validation.cjs`, `node tests/check-database.cjs`, `node tests/check-server-records.cjs`, `node tests/check-map-service.cjs`.
