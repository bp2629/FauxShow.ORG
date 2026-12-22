# GitHub → Cloudflare deployment

Target repository: https://github.com/bp2629/FauxShow.ORG
Target domain: fauxshow.org

The GitHub connection and domain are not yet configured by these files.

1. Publish this project’s source to the target repository. Include `public/images/manifest.json`, each product’s optimized `.web` photos, the five MP3s, brand assets, fonts, and the source files. Original product photos remain local.
2. In Cloudflare Workers & Pages, import the GitHub repository. Select the production branch (normally main).
3. Set root directory to the repository folder containing package.json. Build command: `npm run build`. Deploy command: `npx wrangler deploy`. Use Worker name `faux-show-store`, matching wrangler.jsonc. Standard npm dependency installation must be enabled.
4. Deploy and test the workers.dev address. No Sites credentials or R2 binding are needed: photos, fonts, GIF and music are served as static assets. No Python installation is needed for deployment; builds use the committed optimized photo manifest.
5. Add fauxshow.org in the Worker’s Settings → Domains & Routes → Custom Domain. Configure www to redirect to the primary address if desired.
6. Push future edits to the production branch to deploy automatically.

Local build: install Node.js 22+ and run `npm install`, then `npm run build`. Run `npm run deploy` after authenticating Wrangler to deploy manually.

Product content is in catalogue.csv. New photos must be optimized locally using scripts/prepare-images.py (Python with Pillow), then commit the generated .web files and manifest. Add music to public/audio/playlist.json and place MP3 files in public/audio; the build includes them automatically.

Stripe Checkout and D1-backed reservations are implemented. Checkout stays unavailable until the database binding and Stripe secrets are configured. Follow `STRIPE-SETUP.md` before enabling test payments or live checkout.

Never commit .env, .dev.vars, credentials, or payment secrets. Payment credentials belong in Cloudflare runtime secrets.
