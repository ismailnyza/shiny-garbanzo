// Sets up a restaurant from a JSON file and writes a printable sheet of table QR codes.
//   API_URL=http://localhost:8080 OWNER_EMAIL=... OWNER_PASSWORD=... npm run load-menu -- scripts/example-menu.json
// The owner account is registered if it does not exist. Each run creates a new restaurant.
import { readFile, writeFile } from 'node:fs/promises'
import QRCode from 'qrcode'

const { API_URL = 'http://localhost:8080', OWNER_EMAIL: email, OWNER_PASSWORD: password } = process.env
const file = process.argv[2]
if (!email || !password || !file) {
  console.error('Set OWNER_EMAIL and OWNER_PASSWORD, and pass a menu JSON file.')
  process.exit(1)
}

let token
async function call(path, body) {
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok) throw Object.assign(new Error(`${path}: ${JSON.stringify(json.error)}`), { status: res.status })
  return json.data
}

const menu = JSON.parse(await readFile(file, 'utf8'))
await call('/auth/register', { email, password, role: 'OWNER' }).catch((e) => {
  if (e.status !== 409) throw e
})
token = (await call('/auth/login', { email, password })).access_token

const { name, currency, timezone } = menu
const restaurant = await call('/restaurants', { name, currency, timezone })
for (const [c, category] of menu.categories.entries()) {
  const created = await call(`/restaurants/${restaurant.id}/menu/categories`, { name: category.name, sort_order: c })
  for (const [i, item] of category.items.entries()) {
    const { price, ...rest } = item
    await call(`/restaurants/${restaurant.id}/menu/categories/${created.id}/items`, {
      ...rest,
      price_cents: Math.round(price * 100),
      sort_order: i,
    })
  }
}

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const cards = []
for (const code of menu.tables) {
  const table = await call(`/restaurants/${restaurant.id}/tables`, { table_code: code })
  const svg = await QRCode.toString(table.qr_url, { type: 'svg', margin: 1 })
  cards.push(`<figure>${svg}<figcaption><b>${escape(name)}</b><br>Table ${escape(code)}<br>Scan to order</figcaption></figure>`)
  console.log(`Table ${code}: ${table.qr_url}`)
}
const out = `qr-${restaurant.slug}.html`
await writeFile(
  out,
  `<!doctype html><meta charset="utf-8"><title>${escape(name)} QR codes</title><style>body{font-family:sans-serif;display:flex;flex-wrap:wrap}figure{width:60mm;text-align:center;border:1px dashed #999;padding:4mm;margin:2mm;break-inside:avoid}</style>${cards.join('')}`,
)
console.log(`\nPrint ${out}\nKitchen screen: <your web address>/kitchen?r=${restaurant.id}`)
