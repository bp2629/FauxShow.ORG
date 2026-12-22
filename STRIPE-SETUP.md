# Faux Show: Stripe setup

The integration is prepared for USD, free US-only shipping, and Stripe-hosted Checkout. It starts in **test mode** and stays unavailable until its database and secrets are configured. No card details or secret keys go into the website files or GitHub. Stripe stores customers' contact and delivery details; the database stores order IDs, item snapshots, reservation state and amounts.

## 1. Create the order database

In Cloudflare → Storage & databases → D1 SQL Database, create **faux-show-orders** on your existing free plan. Copy its Database ID (a UUID, not a secret).

In a terminal at this repository, run:

```sh
node scripts/configure-d1.mjs YOUR_DATABASE_ID
```

This writes the `DB` binding into `wrangler.jsonc` so future GitHub deployments preserve it. Do not put a placeholder ID in the file.

Open the D1 database's Console. Paste the contents of `migrations/0001_orders.sql` and run it to create the tables and stock-protection trigger. Alternatively, with Wrangler installed and authenticated:

```sh
npx wrangler d1 migrations apply faux-show-orders --remote
```

Use one method for this initial schema setup. Applying this initial SQL again is safe. Future migrations should use Wrangler.

## 2. Save the test API key in Cloudflare

Open Stripe's **test mode or sandbox**, then Developers → API keys. Copy the **secret** key starting `sk_test_` or `rk_test_`.

In Cloudflare → Workers & Pages → fauxshow-org → Settings → Variables and Secrets → Add, add it as type **Secret** with name:

```
STRIPE_SECRET_KEY
```

Do not paste it into chat, GitHub, an ordinary public environment variable, or the HTML. A publishable key is not needed for this Stripe-hosted redirect integration.

## 3. Create the test webhook

In Stripe's same test mode/sandbox, open Workbench → Webhooks (or Developers → Webhooks) → Add destination. Choose events from **your account**, a webhook endpoint, and enter:

```
https://www.fauxshow.org/api/stripe/webhook
```

Select these events:

- `checkout.session.completed`
- `checkout.session.expired`
- `checkout.session.async_payment_succeeded`

Copy that destination's signing secret starting `whsec_`. In Cloudflare, add another **Secret**:

```
STRIPE_WEBHOOK_SECRET
```

Payments are limited to cards (including eligible card wallets); delayed bank-payment methods are not enabled. Payment notifications are signature-verified with Stripe's official SDK. The success page also checks payment with Stripe; visiting that page alone never marks an order paid.

## 4. Deploy

Check `wrangler.jsonc` contains your real D1 database ID and these existing settings:

- `STORE_URL`: `https://www.fauxshow.org`
- `STORE_ALTERNATE_ORIGIN`: `https://fauxshow.org` (allows checkout from either hostname)
- `CHECKOUT_MODE`: `test`
- `STORE_CURRENCY`: `usd`
- `SHIPPING_CENTS`: `0`
- `STRIPE_AUTOMATIC_TAX`: `false` (test-stage setting only)

Commit the changes in GitHub Desktop and Push origin. Cloudflare's build remains `npm run build`, deploy command `npx wrangler deploy`. Secrets remain in Cloudflare; they are not committed.

## 5. Test before accepting real payments

Open **https://www.fauxshow.org**, add an in-stock size to the cart, then Checkout. Use Stripe's test card **4242 4242 4242 4242**, a future expiry, and any CVC, with a US shipping address. Never use a real card in test mode.

Confirm:

1. The checkout has the correct item, size/graphic, USD price and free shipping.
2. The successful order appears in Stripe test payments, with its shipping details.
3. Returning to the store shows a successful **test** payment and clears the purchased cart selections.
4. The purchased stock decreases. Reload another browser to verify shared stock.
5. A second buyer cannot reserve the same last unit.
6. Cancelling checkout returns the stock; abandoned checkout releases after Stripe's ~31-minute expiry, usually immediately by webhook and otherwise within the 10-minute reconciliation schedule.
7. Stripe's webhook destination shows successful deliveries.

Test payments and reservations are separated from live inventory. There is no need to erase test orders before launch.

## 6. Switch to live only after testing

Finish Stripe's business activation, receipt settings, customer support details and payout setup. Decide and configure tax collection for your business before launch. This implementation does not determine your tax obligations. If you use Stripe Tax, configure its registrations in Stripe and set `STRIPE_AUTOMATIC_TAX` to `true`; confirm its usage fees first. If a different tax setup is needed, implement it before proceeding.

Then:

1. Create a **live-mode** webhook at the same endpoint, for the same events.
2. Replace Cloudflare's `STRIPE_SECRET_KEY` with the live `sk_live_` or `rk_live_` key.
3. Replace `STRIPE_WEBHOOK_SECRET` with the live destination's signing secret.
4. Change `CHECKOUT_MODE` to `live` and set `TAX_SETUP_CONFIRMED` to `true` in `wrangler.jsonc` only after the tax choice is complete. Commit and push.
5. Verify the live checkout's prices, delivery address collection, shipping and taxes.

The code refuses live checkout until `TAX_SETUP_CONFIRMED` is set. Switching modes temporarily pauses checkout if the key and mode do not match.

## Stock and order management

`catalogue.csv` remains the source of product names, descriptions, options, prices and **total units put on sale**. Confirmed sales and outstanding checkout reservations are subtracted from those totals by D1. Do not also subtract sales manually from the CSV, which would subtract them twice. For restocks, increase the CSV totals by the added units and push. Keep existing product IDs and option names stable after sales.

Price/description changes affect new checkouts. An already-open checkout retains its original price and stock reservation. A browser cart alone does not reserve stock.

Find paid orders, customer delivery addresses, receipts and refund tools in Stripe. Pack and ship orders manually. Refunds do **not** automatically restock goods, because a refund does not establish that the garment was returned. Ask for an inventory adjustment when returned goods are ready to sell again. Never delete paid order rows to restock an item.

Checkout requests have a modest per-IP limit. Ambiguous Stripe API failures keep stock reserved until Stripe confirms its status; a scheduled task retries and reconciles these orders. The D1 database must remain available for checkout and current availability.

The code uses Cloudflare Workers and D1; stay on their free plans and monitor usage limits. Stripe payment processing and optional tax services have their own usage charges.

Official references: [Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create), [limited inventory](https://docs.stripe.com/payments/checkout/managing-limited-inventory), [fulfilment](https://docs.stripe.com/checkout/fulfillment), [D1 batches](https://developers.cloudflare.com/d1/worker-api/d1-database/).

## Checkout branding

New Checkout Sessions apply Faux Show branding in `worker/commerce.mjs`: cream `#FEFBE6`, near-black `#111111` buttons, rectangular controls, Inconsolata monospace text, and the existing `/brand/cursive-logo.png` logo on the current store origin. Stripe's full-page Checkout supports selected fonts rather than the site's uploaded TTF. The original logo is used unchanged, including its white background. These per-session settings override the corresponding Dashboard defaults for this checkout; receipt and business-wide branding remain managed in Stripe.

Open a **new** checkout after deploying branding changes. Existing open Sessions retain their original appearance. Return using Checkout's back button to cancel the preview and release the reserved items. The logo URL follows the checkout origin, including the temporary workers.dev address.

## Custom domain checkout

The current checkout origin is `https://www.fauxshow.org`, with `https://fauxshow.org` as an alternate allowed origin. The `www` hostname has been verified to serve the updated storefront over HTTPS. Both custom hostnames should remain attached to the existing `fauxshow-org` Worker; do not add an arbitrary A record manually.

Edit the existing **sandbox** webhook destination URL to:

```text
https://www.fauxshow.org/api/stripe/webhook
```

Keep the same events, Snapshot format, and signing secret. Push the configuration change and test from the `www` domain. The workers.dev URL stays enabled for previews, but is no longer an allowed checkout origin. This domain change does not enable live payments or tax collection.

## Launch readiness update

Use [LAUNCH.md](LAUNCH.md) as the current launch checklist. The business is Cabeza Skateboards Limited Liability Company, an Idaho single-member LLC, and orders are packed/shipped from New York. Both states' actual registration requirements must be reviewed; the earlier New York-only checklist was written before the LLC's state was clarified. Taxes and live payments remain disabled. Clothing tax-code preparation, Checkout policy links and the new privacy notice are ready to publish, but do not complete government registration or Stripe account activation.

## Live switch now prepared

You confirmed live Stripe Tax and payout setup are complete. The local `wrangler.jsonc` is now prepared with `CHECKOUT_MODE: live`, `STRIPE_AUTOMATIC_TAX: true`, and `TAX_SETUP_CONFIRMED: true`. Live credentials and the deployment are still pending. Before pushing, create a **live** Snapshot webhook at `https://www.fauxshow.org/api/stripe/webhook` and save the live API key plus live webhook signing secret as runtime Production secrets on `fauxshow-org`. Replacing keys before the code switch may temporarily pause checkout; pushing this configuration enables real payments. The integration's automated checks do not verify the account's tax registrations or actual live tax calculations.
