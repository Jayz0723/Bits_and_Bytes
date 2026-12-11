## Shared Wi-Fi server and database

Double-click `start-store.cmd` and open the printed **Same-network address** on another device connected to the same private Wi-Fi. Accounts, addresses, orders, return requests and chat records are stored centrally. Owner record pages are available at `/admin`, `/orders`, `/users`, `/addresses`, `/chats`, `/returns`, and `/activity`. See [the setup and owner-records guide](docs/LOCAL-NETWORK-BACKEND.md).

# Bits and Bytes

Start here: open [index.html](index.html) in your browser. No build step is needed.
This repository contains only the Bits and Bytes store, not AgrikAIzen.

## Folder Map

Python powers the server-side website search. See [Python backend processes](docs/PYTHON-BACKEND.md)
for setup, request flow, file responsibilities and testing.

```text
Bits-and-Bytes/
  index.html              Homepage and starting point
  pages/                  All other store pages
  css/                    Styles and responsive layouts
  js/                     Catalog data and website behavior
  images/                 Pictures grouped by purpose
    products/             Product photos and extra viewing angles
      legacy/             Older image slots kept for existing references
    branding/             Store and manufacturer logos
    showcase/             Homepage, banners, and editorial photos
    guides/               Interactive PC/laptop component images and maps
    social/               Facebook, Instagram, X, and YouTube logos
    icons/                Local interface icons (cart, search, and play)
    decor/                Small background and border artwork
    placeholders/         Spare image placeholders
    uploads/              Existing numbered pictures from the project
  audio/                  Background music and its original copy
  videos/                 Local product previews for inline playback
  downloads/              PDF guide and text manuals
  docs/                   Project and classroom documentation
    image-sources/        Photo-source records and editing notes
  tests/                  Browser checks, separate from website code
  examples/               Original classroom practice page
```

## Find What You Want to Edit

| Change | File |
| --- | --- |
| Homepage, banner, and showcase | [index.html](index.html) |
| Product list and filters | [pages/products.html](pages/products.html) |
| Product details and configurations | [pages/product.html](pages/product.html) |
| New monitors/GPUs, retail price sources, media and catalog brands | [js/catalog-updates.js](js/catalog-updates.js) |
| Build Your Own PC | [pages/build.html](pages/build.html) |
| Cart and checkout | [pages/cart.html](pages/cart.html) |
| Login and registration | [pages/login.html](pages/login.html) |
| Support form and FAQ | [pages/contact.html](pages/contact.html) |
| Homepage support preview | [pages/support-widget.html](pages/support-widget.html) |
| Interactive hardware guide | [pages/components.html](pages/components.html) |
| About, policies, and downloads | `pages/about.html`, `pages/terms.html`, `pages/warranty.html`, `pages/downloads.html` |
| Products, variants, galleries, and builder choices | [js/data.js](js/data.js) |
| Product descriptions and manufacturer reference links | [js/product-descriptions.js](js/product-descriptions.js) |
| Promo/voucher codes, minimums, and discount limits | [js/vouchers.js](js/vouchers.js), [voucher notes](docs/VOUCHERS.md) |
| Component filter names (RAM, storage, and more) | `computerPartCategories` in [js/data.js](js/data.js) |
| Shared shopping, accounts, navigation, and builder logic | [js/app.js](js/app.js) |
| Product comparison | [js/shopping-tools.js](js/shopping-tools.js) |
| Message drafts and attachment previews | [js/support-form.js](js/support-form.js) |
| Shared colors and base styles | [css/styles.css](css/styles.css) |
| Catalog layout | [css/shop.css](css/shop.css) |
| Storefront presentation | [css/storefront.css](css/storefront.css) |
| Support colors and layout | [css/support.css](css/support.css) |
| Comparison and list-view styles | [css/shopping-tools.css](css/shopping-tools.css) |

## Images and Documents

The homepage uses Microsoft's Surface Laptop Studio 2 product preview from its
manufacturer page, saved in `videos/`. It plays silently in the page, including
when opening the HTML file directly. Playback pauses offscreen and respects reduced
motion settings. Edit the video source and caption in `index.html`; playback and
the pause button are handled by `wireHomeVideo()` in `js/app.js`.

Shared navigation and the cart badge are in `js/app.js`; their appearance and the
full-width banners are in `css/storefront.css`. The navigation shrinks on scroll.
The catalog category buttons update the same filters as the sidebar. Brand and search shortcuts use
`pages/products.html?brand=Microsoft` and `pages/products.html?q=Mac+mini`.
Brand logos identify stocked product brands, not endorsements or formal partnerships.

See [the image guide](docs/IMAGES.md) for photo locations and editing instructions.
See [the catalog expansion guide](docs/CATALOG-EXPANSION.md) for the new products,
manufacturer references, and instructions for assigning component categories.
See [the classroom checklist](docs/CLASS_REQUIREMENTS.md) for the required HTML,
CSS, and JavaScript features. The PDF is in [downloads/PC_GUIDE.pdf](downloads/PC_GUIDE.pdf).

Pages inside `pages/` have `<base href="../">`. Their shared asset paths start at
the project root, just like the homepage. Page links include `pages/`; CSS image
URLs use `../images/` because the stylesheets live inside `css/`.
Keep this base tag when editing a page. Run or publish the whole project folder,
not only the `pages/` folder.

## Browser Checks

From the project folder, run the check you need:

```text
node tests/check-file-structure.cjs
node tests/check-checkout-account.cjs
node tests/check-shop-layout.cjs
node tests/check-shopping-tools.cjs
node tests/check-support-design.cjs
node tests/check-storefront.cjs
node tests/check-social-links.cjs
```

Tests use Node, Playwright, and Microsoft Edge. `tests/browser.cjs` first looks
for a normal Playwright installation, then the bundled local Codex runtime.
Screenshots go into `images/previews/`, which is kept out of GitHub.
Temporary development tools in `tmp/` and duplicate photo backups in
`images/originals/` also stay local. No original files were deleted during organization.

## Store Limitations

The connected version has server-checked accounts and database-backed addresses.
Orders and tracking now persist on the server. Payment processing still requires a provider; these are not real
payments or courier bookings. Use a unique password, not a password reused elsewhere.
Direct HTML previews retain browser-only accounts and tab-based sign-in.

## Connected Accounts and Overseas Checkout

Run `npm start` with Node.js 24+, then open `http://localhost:4173` for SQLite-backed accounts and address books. Opening HTML files directly uses browser-only storage. See [Database and overseas setup](docs/DATABASE-AND-OVERSEAS.md) for shipping settings, database location, and deployment limitations.

### Local JSON records

Open `data/json/` in VS Code while running the store. Each file contains an indented JSON array, like the Python lesson. SQLite remains the source of truth. The server rebuilds the files on startup, refreshes affected lists after submissions, and checks for changes from the Python owner tools every five seconds. Editing a JSON file does not change the store.

- `orders.json` includes items, delivery details, discounts and payment status. `returns.json` and `reservations.json` track returns and reserved stock.
- `users.json`, `addresses.json` and `activity.json` contain accounts, saved address books and activity including logins.
- `chats.json` and `support.json` contain conversations and contact form submissions.
- `catalog.json` contains products and `shopping.json` contains each account's latest cart, wishlist and comparison selections.

Keep the data directory private. These files contain customer information and are excluded from Git. Use the store server to serve the site. A generic static server could expose the data directory.

Contact and homepage support messages now save to the database, with a reference number and optional photo. Owners can review them at `/messages`. For no-credit chat, set `CHAT_MODE=local` in the private `.env` and restart the server; this uses a limited store guide rather than AI. See [LAN records and chat setup](docs/LOCAL-NETWORK-BACKEND.md).

See [record coverage](docs/RECORD-COVERAGE.md) for every owner list and which browser-only features do not create central records.

## Start with the Run button

Open `run.py` and choose **Run Python File in Terminal**. Python starts the existing Node.js server; Node.js 24+ must be installed. The terminal prints the local URL and current network URLs after the server is listening. Use the Wi-Fi/Ethernet URL on a phone connected to the same network. Keep the terminal open; Ctrl+C stops the website.

Alternatively, open the **Bits-and-Bytes folder** in VS Code, choose **Run and Debug → Run Bits & Bytes website**, then press F5. This configuration also uses the integrated terminal. `npm start` and `start-store.cmd` print the same addresses. Running an HTML file or Live Server alone does not start this database backend. If port 4173 is already in use, stop the existing store instance before starting another.
