# Faux Show storefront

## Where to edit products

**Edit `catalogue.csv` in the root of this project.** This is the authoritative catalogue bundled into the site. Every deployment uses this exact file; previously uploaded database/storage copies cannot override it.

To use Numbers, edit your workbook, choose **File → Export To → CSV**, and replace this project's `catalogue.csv` with the exported CSV. The `.numbers` workbook itself is not read by the website.

Build and check the source, commit/push it, and publish through the site's deployment workflow. A Git push alone does not currently deploy on this Sites host. The CSV requires no separate browser import. Existing storefront tabs refresh the catalogue within 30 seconds or when focused after publication.

## CSV columns

`Name`, `Type`, `Quantity`, `Size Breakdown`, `Other Option Name`, `Other Options`, `Other Options Breakdown`, `Description`, `Price`. Optional: `ID` for stable product identity across renames. A blank initial column from Numbers is accepted. Prices are in USD.

Regular sizes: xs, s, m, l, xl. Jean/Jeans sizes: 28, 29, 30, 31, 32, 33, 34.

- `Size Breakdown`: repeated sizes count units. `M, M, L` is two M and one L. `M:2,L:1` is also accepted. Blank means zero stock.
- `Other Options`: comma-separated choices, such as `Jerry, Prevlis, Unicorn`. Decorative quotes around each choice are stripped.
- `Other Options Breakdown`: one size/option combination per unit, such as `M-Prevlis, M-Unicorn, L-Jerry`. Option matching ignores case. For every size, these counts must equal Size Breakdown. Missing combinations are sold out. With no option breakdown, choices share stock for each size.
- `Quantity` is informational. Size Breakdown always controls totals; a mismatch produces a build warning.
- `Price`: a nonnegative amount with up to two decimal places. Blank displays “Price to be confirmed.”

CSV fields containing commas must be quoted. A spreadsheet export handles this automatically. Invalid sizes, unknown options, inconsistent variant breakdowns, and duplicate product IDs stop the build before publication.

Removing rows removes products. Carts are checked against the latest size/option stock and prices. Cart additions do not reserve stock. Once Stripe/D1 setup is complete, starting checkout reserves shared stock; confirmed payments consume it. CSV stock is the total quantity put on sale, with reservations and sales subtracted by D1. Increase CSV totals for restocks; do not manually subtract sales again. Keep product IDs stable. See `STRIPE-SETUP.md` for account setup and stock management.

## Files and commands

- `catalogue.csv`: EDIT THIS FILE for product content, stock, options, and prices.
- `public/index.html`: storefront layout and cart behavior.
- `catalogue.mjs`: CSV validation and size/option stock mapping.
- `scripts/build.mjs`: validates and embeds the CSV in `dist/server/index.js`.
- `worker/index.js`: serves the bundled catalogue. It never reads an uploaded storage copy.
- `dist/`: generated deployment output; do not edit directly.

Run `node scripts/build.mjs`, then `node --test tests/catalogue.test.mjs` and `node scripts/validate-artifact.mjs` before publication. Local UI preview: `node scripts/preview.mjs`.

The Site remains private. Product updates are made through `catalogue.csv` in the source files. The existing R2 binding is retained but is no longer used for catalogue data.

## Background music

Tracks live in `public/audio/`. Add an MP3 there and append `{ "title": "Track name", "file": "track-name.mp3" }` to `public/audio/playlist.json`, then build and publish. The filenames must use letters, numbers, hyphens or underscores. The build records the playlist and content-hashed URLs; hosted tracks are streamed from R2 media storage with byte ranges for playback and seeking. New tracks must also be uploaded to that storage before publication.

The playlist starts on page load when browser autoplay permits it. The browser handles any native permission UI. The site does not show a custom permission dialog. If autoplay is blocked, clicking Enter retries playback within that user interaction, or visitors can use Music → Play. The header's Music button reveals previous, pause/play and next controls. Playback stays active across storefront navigation; reaching the final track loops to the first.

Run all checks with `node --test tests/*.test.mjs`.

## Product photography

Place photos in `public/images/<Image Folder>/`. The CSV's Image Folder column maps each product to its folder. The first numbered photo is used for the main listing. `Cover.png` files are ignored. Numbered photos form the gallery in natural filename order (1, 2, … 10). Covers are excluded from the gallery. Add or replace photos, then build and publish. Originals are preserved; the build creates optimized WebP copies in ignored `.site-cache/` storage. Building requires Python with Pillow (`IMAGE_PYTHON` can select the Python executable).

Full-resolution photos are kept locally and excluded from Git. Optimized copies in each product folder’s `.web/` directory and `public/images/manifest.json` are tracked for deployment. Source builds without originals reuse that manifest.

## Stripe checkout

See [STRIPE-SETUP.md](STRIPE-SETUP.md) for test keys, the D1 database, webhook setup, testing, and the separate live-mode launch checklist. The implementation is in `worker/commerce.mjs`; database schema is in `migrations/0001_orders.sql`.

## Customer information

Footer links open `#shipping`, `#returns`, and `#contact`. Their text is in the `information` object inside `public/index.html`. Shipping is free within the US, with 1–2 business days to prepare orders (not a delivery estimate). Returns are not currently accepted; customers with damaged or incorrect orders are directed to support, with applicable legal rights preserved. Support email: ben.parker5531@gmail.com. A short preparation and returns notice also appears in the cart before checkout.

## Launch and operation

See [LAUNCH.md](LAUNCH.md) for the current business details, the remaining account/tax steps, live-mode switch, receipts and manual fulfilment/tracking workflow. The operator is Cabeza Skateboards Limited Liability Company (Idaho LLC), with packing/shipping in New York. The privacy notice is at `#privacy` and includes the store's actual browser storage and service-provider practices. The order result page shows the order reference and support contact.

`PRODUCT_TAX_CODE` in `wrangler.jsonc` is prepared for Stripe's verified Clothing & Footwear category (`txcd_30011000`). Prices are tax-exclusive. The current local launch configuration is prepared for live payments and automatic tax following your account-setup confirmation. Save live Stripe runtime secrets before deploying it. It does not register the business with tax authorities. See `LAUNCH.md` for the switch sequence.

## Background texture

`public/brand/evendotpattern.png` is the original transparent dot tile. The final `body` background rule in `public/index.html` repeats it at 250 CSS pixels wide, with the height scaled proportionally over the existing cream colour. The export already has low-opacity dots, so no extra fading is applied. Cloudflare publishes it as a static brand asset.
