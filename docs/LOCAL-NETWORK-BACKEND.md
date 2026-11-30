# Running the shared store on your Wi-Fi

The host computer runs `server.cjs`; phones and other computers open its IP address and port. This follows the central-server pattern in COMPROG_BACKEND, while retaining the site's existing Node backend and Python search service. The reference folder is unchanged.

## Start and connect

1. Install Node 24 or later and Python 3.10 or later on the host computer.
2. Double-click `start-store.cmd` in this folder (or run `npm start`).
3. Open the printed `Same-network address`, for example `http://192.168.1.20:4173`, on a device connected to the same private Wi-Fi. Use the actual address printed on your computer, not the example address.
4. Keep the server and host computer running. If Windows asks, allow Node on **Private networks**. Do not forward the port on the router.

`localhost` only works on the host computer. Guest Wi-Fi and access-point isolation can prevent devices from reaching each other. IP addresses can change when reconnecting Wi-Fi. `HOST` defaults to `0.0.0.0`; set `HOST=127.0.0.1` in `.env` to disable LAN access. `PORT` defaults to 4173. Restart after configuration changes.

## What is saved

The single SQLite database is `data/store.sqlite` (or `DATABASE_FILE` in `.env`). All devices connecting to this server use that database.

- Users and hashed passwords; server-checked, HttpOnly cookie sessions.
- Saved addresses and default address, with conflict protection between devices.
- Orders, exact order-time items/totals, payment state and fulfillment events.
- Stock reservations for catalog items and configured add-ons. Custom builds are made-to-order and require component availability confirmation.
- Return requests and withdrawals for delivered, paid orders.
- Chat questions and server replies. Signed-in users can restore their own conversation; anonymous chats are recorded but not exposed to other visitors.
- Account, address, profile, order, return and owner-update activity records. Passwords, session tokens, payment card details and API keys are not recorded in activity logs.

Cart and wishlist selections remain browser-local. Old browser-only demo orders are not imported as real transactions. New accounts must register; new databases no longer create the old sample account automatically. Existing database accounts are preserved.

## Order process

1. Register or sign in, choose products and save/select a shipping address.
2. Checkout sends item/variant and configuration identifiers to the server.
3. The server derives prices from the checked-in catalog, validates compatibility for builds, calculates the voucher and shipping, and checks stock.
4. A database transaction records the order and reserves stock. Repeated confirmation requests return the same order. The browser clears the cart only after a successful response.
5. Sign in on another device to see the order in My account / Tracking. Reload or return to the tab to refresh statuses.

Orders are durable records, not proof of payment. Cards, GCash and Maya remain **Awaiting payment confirmation**; no payment gateway is connected. COD and pickup remain due. The pickup point is still fictional. No courier or pickup reservation is automatically booked. Existing GCash QR is retained; verify its recipient independently before any real transfer. Online checkout does not collect card numbers or security codes. Public deployment requires HTTPS, a payment provider and operational fulfillment integration; private-LAN HTTP is intended for local demonstrations.

## Owner record pages

Open `/admin` for the dashboard, or go straight to a record list:

- `/messages` — submitted contact/support messages and private photo attachments.
- `/orders` — customer orders, totals, payment state, items, contact and delivery details. `/list` is an alias.
- `/users` — registered user IDs, names, emails and registration dates when recorded. No passwords or password hashes are displayed.
- `/addresses` — saved customer addresses and default-address labels.
- `/chats` — customer questions, AI replies and service status.
- `/returns` — return requests and their current status.
- `/activity` — account, order and other recorded actions.

Use the same server IP and port as the storefront. Sign in using an approved owner account. Regular customer accounts cannot view these lists. Search is available on each list, with 25 records per page; on phones, swipe the table sideways for additional columns. The pages display live database records, not sample data. Refresh to see new entries.

Owner access must be granted on the host computer, never through public registration:

```powershell
python backend/manage.py grant-owner owner@example.com
python backend/manage.py revoke-owner owner@example.com
```

The account must already be registered. Owner authorization is checked on every page request, including after revocation. These pages are read-only; use the tools below for confirmed payment and delivery updates.

## Owner records and updates (on the host only)

Python can inspect the SQLite records without exposing an unauthenticated records page:

```powershell
python backend/manage.py summary
python backend/manage.py users
python backend/manage.py orders
python backend/manage.py activity
python backend/manage.py returns
python backend/manage.py messages
python backend/manage.py backup data/backups/store-backup.sqlite
```

Choose a new backup filename each time. Use SQLite's backup command above while the server is running, rather than copying only the `.sqlite` file and missing its write-ahead log. The backup contains private records: keep it off GitHub.

After independently verifying a real payment, record it locally:

```powershell
python backend/manage.py confirm-payment BB-ORDERID --reference ACTUAL-REFERENCE
```

After the next fulfillment step actually happens:

```powershell
python backend/manage.py advance-order BB-ORDERID --confirm
```

Each call advances one step (recorded → preparing → dispatched/ready → out for delivery/collection arranged → delivered/collected). Customers cannot advance real orders themselves. Owner actions are logged. Return requests do not automatically issue refunds. Pending stock reservations require owner review; there is currently no automated cancellation/restocking workflow.

Use `--database PATH` before the command if `DATABASE_FILE` points elsewhere. The server's static file allowlist blocks direct access to the database, source backend, backups and `.env`.

## Chat

Keep `OPENAI_API_KEY` only in the host's `.env`, with `OPENAI_MODEL`. Restart the server after changing it. The API key is never sent to browsers. Set `CHAT_MODE=local` for basic catalog and FAQ guidance without API calls. Set `CHAT_MODE=auto` to use OpenAI with a local fallback on service/quota failure, or `CHAT_MODE=ai` for AI-only operation. Restart after changes. The local guide is rule-based and has limited language understanding. AI replies need internet connectivity and available API credits. Tests use a mock provider; they do not spend API credits.

## Checks

```powershell
node tests/check-support-records.cjs
node tests/check-support-design.cjs
node tests/check-admin-pages.cjs
node tests/check-server-records.cjs
node tests/check-database.cjs
node tests/check-ai-chat.cjs
```

These use separate temporary databases, not your customer database. They check restart persistence, ownership, duplicate requests, tampered prices, shared addresses, chat history and checkout.

## Form submission records

Contact and homepage support forms now POST to `/api/support`, validate on the server, and show a reference only after saving. Optional photos are resized to JPEG (up to 512 pixels / 60 KB) and stored in SQLite; view them through the owner-only `/messages` page. Failed submissions retain their fields. Retrying the same request does not create a duplicate. Guest submissions are supported, with rate limits. There are no automatic email notifications.

Registration/login, profile edits/photos, saved addresses, checkout orders and return requests use their existing database endpoints. Search/filter forms only search; quick-order and PC-builder controls add selections to the cart, and those items become database orders at confirmed checkout. This avoids creating orders from unfinished selections.
