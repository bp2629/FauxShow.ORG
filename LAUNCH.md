# Faux Show launch and order-handling guide

## Business and storefront

- Operator: **Cabeza Skateboards Limited Liability Company**, an Idaho single-member LLC.
- Orders are packed/shipped from **New York**.
- Store: **https://www.fauxshow.org**; alternate origin: **https://fauxshow.org**.
- Customer support: **ben.parker5531@gmail.com**.
- Free US shipping; preparation in **1–2 business days**, separate from transit time.
- Returns are not currently accepted; damaged/incorrect orders go to support and applicable legal rights remain unaffected.
- You confirmed the prices and stock in `catalogue.csv` are the final launch quantities. Test orders are isolated from live inventory.

## What is prepared in the code

- Stripe-hosted checkout with Faux Show logo, cream background, dark rectangular buttons and Inconsolata text.
- Shipping, returns, contact and privacy pages linked in the footer.
- Shipping/returns/privacy links shown in Checkout before payment.
- Confirmed order reference and support email on the order result page.
- D1 stock reservations, signed payment/expiry notifications, cancellation and missed-event recovery.
- Standard clothing category `txcd_30011000` (Stripe's “Clothing & Footwear”), with tax **added to** catalogue prices when automatic tax is enabled. Review category applicability before launch.
- Live mode, automatic tax and tax-setup confirmation are now prepared in the local configuration following your confirmation that live Stripe Tax and payouts are set up. The deployed site remains on its previous configuration until you push. Save live runtime secrets before pushing this change.

## 1. Resolve tax registrations before real sales

An Idaho LLC registration does not by itself settle sales-tax collection obligations. Inventory and fulfilment in New York are relevant. Review New York registration for the actual operation and Idaho registration for the Idaho business, with the tax agencies or your accountant.

- New York: [registration requirements](https://www.tax.ny.gov/pubs_and_bulls/tg_bulletins/st/do_i_need_to_register_for_sales_tax.htm) and [Certificate of Authority application instructions](https://www.tax.ny.gov/pubs_and_bulls/tg_bulletins/st/how_to_register_for_nys_sales_tax.htm). The state says to apply at least 20 days before business requiring registration; obtain the necessary authority before taxable sales.
- Idaho: [who needs a seller's permit](https://tax.idaho.gov/taxes/sales-use/permits/who-needs-a-sellers-permit/) and [regular permit](https://tax.idaho.gov/taxes/sales-use/permits/permits/).

Complete government applications yourself through the official sites. Do not put SSNs, EINs, addresses, bank details or identity documents in chat or GitHub. Consider a qualified tax adviser for the two-state operation. Business/foreign-entity registration questions are separate from sales-tax registration.

## 2. Complete Stripe's live business setup

In your live Stripe account (not a sandbox), finish the account's activation/verification checklist. Use the actual LLC details and disclose the operating/fulfilment locations when requested.

Confirm:

- Identity and business verification have no outstanding requirements.
- Payout bank account and schedule are correct.
- Public business name and statement descriptor are recognisable to a Faux Show customer.
- Store URL is `https://www.fauxshow.org`.
- Support email is `ben.parker5531@gmail.com`.
- Customer-facing shipping/returns/privacy details are published and accurate.
- If Stripe requests policy URLs, use `https://www.fauxshow.org/#shipping`, `/#returns` and `/#privacy` on the same domain.
- Receipt logo, business details and customer support information look correct. Session branding does not configure receipt branding.

Follow Stripe's own secure Dashboard prompts for identity documents, bank information and acceptance of its terms. [Stripe setup guide](https://docs.stripe.com/get-started/account/set-up).

## 3. Configure Stripe Tax, then test tax calculation

Review the fees before activating paid tax services. Stripe Tax Basic is pay-as-you-go; Tax Complete is a different paid plan. [Current pricing](https://stripe.com/tax/pricing).

1. Set the actual business/head-office and fulfilment details in Stripe Tax.
2. Add only the live tax registrations the business actually holds, with correct effective dates. Recording a registration in Stripe does not register your business with the state.
3. Confirm the prepared Clothing & Footwear category matches every product. Future different categories need a code change or per-product tax codes.
4. Use the sandbox's tax-testing workflow to check taxable and exempt addresses/items. Sandbox registration records do not grant authority to collect live tax.
5. When ready for sandbox tax testing, change `STRIPE_AUTOMATIC_TAX` to `true` in `wrangler.jsonc`, commit and push. Leave `CHECKOUT_MODE` as `test`.
6. Verify the checkout adds tax separately from the listed merchandise prices and that the result matches the product category and destination. Do not hard-code one state rate across all US orders. A zero-tax result alone does not prove correct registration or configuration.

Tax calculation/collection and filing/remittance are different tasks. Confirm who will file returns and remit the money. [Stripe product tax codes](https://docs.stripe.com/tax/tax-codes), [Checkout tax setup](https://docs.stripe.com/payments/checkout/taxes).

## 4. Enable receipts and seller notifications

In live Stripe **Settings → Business → Customer emails**, enable **Successful payments** and, if appropriate, **Refunds**. Confirm your public business contact information is complete. Enable the seller notifications you want for new successful payments.

Stripe does not automatically email receipts for sandbox payments; use a manual test receipt from a successful test payment to inspect the branding. Ordinary receipts are sufficient for this store. Post-payment invoice creation is a separate feature and can have extra fees; it is not enabled in this integration. [Stripe receipt guide](https://docs.stripe.com/receipts).

## 5. Practise fulfilment on a sandbox order

1. In Stripe's sandbox, open **Transactions/Payments** and select a successful test purchase.
2. Confirm payment success, ordered garment, size/graphic, quantity and shipping details. The store's order reference is also in Checkout's client reference/metadata.
3. Open the Checkout Session/details when the payment view does not show line items or the full address. Never infer size from the garment name alone.
4. Practise packing the matching item. Do not actually mail a parcel or buy postage for a test address.
5. Choose your carrier/label provider for real orders. Buying postage is a separate shipping expense, even though shipping is free to the customer.
6. For a real paid order, buy the label, pack and dispatch within the advertised preparation window. Save the carrier and tracking number with your order records.
7. Send tracking from your support inbox. The site does not currently send fulfilment/tracking emails automatically.

Suggested tracking email (fill in the bracketed values; do not send this unchanged):

> Subject: Your Faux Show order has shipped — [order reference]
>
> Hi [first name],
>
> Your Faux Show order is on its way.
>
> Carrier: [carrier]
> Tracking number: [number]
> Track your parcel: [carrier tracking URL]
>
> Questions? Reply to this email.
>
> Faux Show

Only fulfil confirmed successful payments. Do not ship a pending, declined or expired checkout. Resolve a damaged/wrong-item issue through support. Refunds are handled in Stripe and do not automatically restock returned garments.

## 6. Final checks

- [x] Successful sandbox payment, webhook delivery and stock decrement were confirmed by you.
- [x] Current CSV prices and launch quantities confirmed by you.
- [ ] Publish and review the new privacy notice and Checkout policy links.
- [ ] Verify both domain names, including HTTPS, and the current webhook URL.
- [ ] Verify both mobile and desktop gallery/cart/checkout navigation.
- [ ] Try a declined card: no paid order or completed stock sale should result. Cancel afterwards to release the open checkout reservation.
- [ ] Cancel an open checkout: stock should return after Stripe confirms expiration.
- [ ] Try two browser windows against the last unit of a size: only one checkout can reserve it.
- [ ] Verify email receipt branding and practise the manual fulfilment workflow.
- [ ] Complete registration/Stripe verification and tax tests.

## 7. Live switch (configuration prepared; credentials/deployment pending)

After the above is complete:

1. In **live Stripe**, create a **Snapshot** webhook for events from **Your account** at:
   `https://www.fauxshow.org/api/stripe/webhook`
2. Subscribe to `checkout.session.completed`, `checkout.session.expired`, and `checkout.session.async_payment_succeeded`.
3. Save the live API key and live endpoint signing secret as `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in **fauxshow-org → Settings → Variables and secrets** (runtime **Production**, not **Builds**).
4. The local `wrangler.jsonc` now has `CHECKOUT_MODE: live`, `STRIPE_AUTOMATIC_TAX: true`, and `TAX_SETUP_CONFIRMED: true`. This is prepared from your live tax-setup confirmation; it does not independently verify government registrations. `PRODUCT_TAX_CODE` is the reviewed clothing category.
5. Commit/push and verify the deployed mode and prices. Changing keys and mode in separate steps can temporarily pause checkout; do it during a quiet period.
6. Finish the last live-configuration review before advertising the store as open. Use Stripe's supported testing workflow; never use a real card to simulate a test payment.

Keep the sandbox destination available for future sandbox testing. Events from the wrong mode are ignored by the integration. Live stock starts from the confirmed CSV quantities, with only live sales/reservations subtracted.

## Daily order and stock routine

Check paid orders and support messages regularly enough to meet the preparation window. Keep a private fulfilment record with order reference, items, dispatch date, carrier and tracking. Do not store card numbers or CVCs.

`catalogue.csv` is the only catalogue to edit. Its stock is the total quantity offered for sale, not the remaining unsold quantity. D1 subtracts paid orders and active checkout reservations. Do not subtract the same sale manually in the CSV. Add restock quantities to those totals, retain product IDs/option names, then push a new build. Do not delete paid D1 orders to restock an item. Keep order/financial records private and deal with privacy requests through support, retaining records only where legitimately required.
