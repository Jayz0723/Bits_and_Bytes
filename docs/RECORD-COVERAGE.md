# Owner record coverage

Open `/admin` on the store server and sign in with an approved owner account. All lists are searchable and paginated. Refresh to see new submissions.

| Feature | Owner page | Source / meaning |
| --- | --- | --- |
| Registration | `/users` | Registered accounts; no password hashes |
| Profiles and pictures | `/profiles` | Current profile; photo requires owner access |
| Owner roles | `/owners` | Approved accounts |
| Login sessions | `/sessions` | Account, expiration and active/expired status; no session tokens |
| Saved addresses | `/addresses` | Account address books |
| Orders | `/orders` | Submitted orders, items and details |
| Payment | `/payments` | Recorded method/status/reference; not automatic payment verification |
| Fulfillment | `/deliveries` | Recorded step numbers and times; not live courier tracking |
| Discounts | `/vouchers` | Voucher used and discount on each order; None means no voucher |
| Stock allocation | `/reservations` | Stock held by orders; not automatically released |
| Products and colors | `/catalog` | Startup mirror of checked-in catalog, prices, configured stock and variant data; not a live market price feed |
| Return/refund requests | `/returns` | Submitted requests; not issued refunds |
| Support submissions/photos | `/messages` | Guest and account contact messages |
| Chat | `/chats` | Stored questions, answers and local/AI service status |
| Activity | `/activity` | Recorded account/order/profile/address/support/owner actions |
| Cart | `/carts` | Latest successfully submitted signed-in cart snapshot |
| Wishlist | `/wishlists` | Latest successfully submitted signed-in wishlist snapshot |
| Comparison | `/comparisons` | Latest successfully submitted signed-in shortlist snapshot |

Shopping snapshots are updated on explicit changes while signed in. They are not orders, do not reserve stock, and do not replace local cart/shortlist behavior. Existing selections are recorded on their next change, not retroactively. Failed snapshot saves leave the local selection intact; another change retries. The most recent submitted device snapshot wins. Browser-local guest selections cannot be viewed centrally.

Recently viewed products, search/filter text, language/currency/music preferences and chatbot animation settings remain on the device. These do not create business transactions. Unsubmitted forms and passwords are not collected for owner browsing. Direct file previews do not use the database. The separate HTML edition is unchanged.

The no-credit guide asks for a category and budget, retains recent context, applies the latest stated budget/category, offers cheaper matches and shows catalog specifications on request. It does not invent benchmarks or access private customer records. `CHAT_MODE=local` makes no OpenAI requests; `auto` uses AI with a local fallback. Full AI still requires available API quota.

Checks: `node tests/check-record-lists.cjs`, `node tests/check-admin-pages.cjs`, `node tests/check-support-records.cjs`, `node tests/check-server-records.cjs`, `node tests/check-database.cjs`, `node tests/check-ai-chat.cjs`.

## Using the owner workspace

Navigation is grouped by sales, customers, catalog and administration. On phones use the “Go to record page” selector. Refresh records reloads the current list and keeps its URL filters.

Orders support customer/name/reference search, an exact payment-status filter, and newest/oldest/highest-total sorting. Pagination preserves the selected filters. The three summary cards describe all orders, not just the filtered results. Expand “View details” for items, totals, recipient, contact and recorded progress. Phone layouts show stacked order cards. These controls only change the view; they do not confirm payments or advance delivery.
