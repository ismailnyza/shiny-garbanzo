// End-to-end check against a running backend (:8080) and web app (:3000).
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const web = 'http://localhost:3000'
const env = { ...process.env, OWNER_EMAIL: `e2e-${Date.now()}@example.test`, OWNER_PASSWORD: 'password123' }
const out = execFileSync('node', ['scripts/load-menu.mjs', 'scripts/example-menu.json'], { env }).toString()
const tableUrl = out.match(/Table T1: (\S+)/)[1]
const restaurant = out.match(/kitchen\?r=(\S+)/)[1]

const browser = await chromium.launch()
try {
  const kitchen = await (await browser.newContext()).newPage()
  await kitchen.goto(`${web}/kitchen?r=${restaurant}`)
  await kitchen.getByPlaceholder('Email').fill(env.OWNER_EMAIL)
  await kitchen.getByPlaceholder('Password').fill(env.OWNER_PASSWORD)
  await kitchen.getByRole('button', { name: 'Log in' }).click()
  await kitchen.getByText('No open orders.').waitFor()

  const diner = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await diner.goto(tableUrl)
  await diner.getByRole('button', { name: 'Add Iced Coffee' }).click()
  await diner.getByLabel('Large').check()
  await diner.getByRole('button', { name: 'Add to order' }).click()
  await diner.getByRole('button', { name: 'Add Chicken Kottu' }).click()
  await diner.getByRole('button', { name: /View order/ }).click()
  await diner.getByRole('button', { name: /Place order/ }).click()
  await diner.getByText('Sent to the kitchen').waitFor()

  // Arrives over the WebSocket, well inside the 20s polling interval.
  await kitchen.getByText('Table T1').waitFor({ timeout: 8000 })
  await kitchen.getByText('1× Iced Coffee').waitFor()
  await kitchen.getByText('Large').waitFor()
  await kitchen.locator('.stat', { hasText: 'Orders today' }).getByText('1', { exact: true }).waitFor()
  await kitchen.getByRole('button', { name: 'Accept' }).click()
  await diner.getByText('Accepted').waitFor({ timeout: 8000 })
  await kitchen.getByRole('button', { name: 'Start preparing' }).click()
  await kitchen.getByRole('button', { name: 'Mark ready' }).click()
  await kitchen.getByRole('button', { name: 'Mark served' }).click()
  await kitchen.getByText('No open orders.').waitFor()

  kitchen.once('dialog', (d) => d.accept())
  await kitchen.getByRole('button', { name: 'Clear T1' }).click()
  await kitchen.getByRole('button', { name: 'Clear T1' }).waitFor({ state: 'detached' })
  console.log('e2e passed')
} finally {
  await browser.close()
}
