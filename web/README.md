# Web app

Diner ordering page (opened by the table QR code) and kitchen screen (`/kitchen`).

## Run locally

1. Start the backend with `FRONTEND_BASE_URL=http://localhost:3000`.
2. `npm ci && npm run dev`
3. `OWNER_EMAIL=you@example.com OWNER_PASSWORD=... npm run load-menu -- scripts/example-menu.json`
4. Open a printed table link, and `/kitchen?r=<id>` in another window.

Prices in the menu file are in whole currency units; `price_delta` in options is in cents.

## Deploy

Build with `VITE_API_URL=https://your-api npm run build` and host `dist/` on any static host that
serves `index.html` for unknown paths. Set the backend's `FRONTEND_BASE_URL` to the web address
before loading menus, because it goes into the QR codes. Use HTTPS.
