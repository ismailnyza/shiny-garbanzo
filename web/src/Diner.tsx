import { useCallback, useEffect, useRef, useState } from 'react'
import { api, liveSocket, money, onColor, uuid } from './api'
import { type Menu, type MenuItem, type ModifierGroup, type Order, type Scan } from './types'

type Line = {
  key: string
  item: MenuItem
  quantity: number
  selections: { group_id: string; options: { option_id: string; quantity: number }[] }[]
  label: string
  unitCents: number
}

const statusText: Record<Order['status'], string> = {
  PENDING: 'Sent to the kitchen',
  ACCEPTED: 'Accepted',
  PREPARING: 'Being prepared',
  READY: 'Ready',
  COMPLETED: 'Served',
  CANCELLED: 'Cancelled',
}

const STEPS: Order['status'][] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY']

const activeGroups = (item: MenuItem) =>
  (item.options_config?.modifier_groups ?? []).filter((g) => g.active !== false)

export function Diner({ qrToken }: { qrToken: string }) {
  const [scan, setScan] = useState<Scan>()
  const [menu, setMenu] = useState<Menu>()
  const [orders, setOrders] = useState<Order[]>([])
  const [cart, setCart] = useState<Line[]>([])
  const [picking, setPicking] = useState<MenuItem>()
  const [cartOpen, setCartOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  // Kept across retries of the same cart so a dropped connection cannot double-order.
  const orderKey = useRef(uuid())

  useEffect(() => {
    orderKey.current = uuid()
  }, [cart, notes])

  useEffect(() => {
    api<Scan>(`/public/scan?token=${encodeURIComponent(qrToken)}`)
      .then(async (s) => {
        setScan(s)
        document.title = s.restaurant.name
        document.documentElement.style.setProperty('--accent', s.theme.primary_color)
        document.documentElement.style.setProperty('--on-accent', onColor(s.theme.primary_color))
        setMenu(await api<Menu>(`/public/sessions/${s.session_token}/menu`))
      })
      .catch((e: Error) => setError(e.message))
  }, [qrToken])

  const session = scan?.session_token
  const refreshOrders = useCallback(() => {
    if (!session) return
    api<Order[]>(`/public/sessions/${session}/orders`)
      .then(setOrders)
      .catch(() => {})
  }, [session])

  useEffect(() => {
    if (!session) return
    refreshOrders()
    const stop = liveSocket(`/ws/sessions/${session}`, refreshOrders)
    const timer = window.setInterval(refreshOrders, 30000)
    return () => {
      stop()
      window.clearInterval(timer)
    }
  }, [session, refreshOrders])

  if (!scan || !menu) {
    return <main className="center">{error ? <p className="error">{error}</p> : <p>Loading menu…</p>}</main>
  }

  const currency = scan.restaurant.currency
  const total = cart.reduce((sum, l) => sum + l.unitCents * l.quantity, 0)

  const addLine = (line: Line) => {
    setCart((current) =>
      current.some((l) => l.key === line.key)
        ? current.map((l) => (l.key === line.key ? { ...l, quantity: l.quantity + 1 } : l))
        : [...current, line],
    )
  }

  const add = (item: MenuItem) => {
    if (activeGroups(item).length) setPicking(item)
    else addLine({ key: item.id, item, quantity: 1, selections: [], label: '', unitCents: item.price_cents })
  }

  const change = (key: string, by: number) =>
    setCart((current) =>
      current.map((l) => (l.key === key ? { ...l, quantity: l.quantity + by } : l)).filter((l) => l.quantity > 0),
    )

  const placeOrder = async () => {
    setSending(true)
    setError('')
    try {
      await api(`/public/sessions/${session}/orders`, {
        method: 'POST',
        body: {
          idempotency_key: orderKey.current,
          notes: notes.trim() || undefined,
          items: cart.map((l) => ({
            menu_item_id: l.item.id,
            quantity: l.quantity,
            selected_options: l.selections.length ? { modifier_selections: l.selections } : undefined,
          })),
        },
      })
      setCart([])
      setCartOpen(false)
      setNotes('')
      refreshOrders()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  const count = cart.reduce((sum, l) => sum + l.quantity, 0)

  return (
    <main className="diner">
      <header>
        <h1>{scan.restaurant.name}</h1>
        <span className="pill">Table {scan.table_code}</span>
      </header>

      {orders.map((o) => (
        <article key={o.id} className="status">
          <strong>{statusText[o.status]}</strong>
          <p>{o.items.map((i) => `${i.quantity}× ${i.name_snapshot}`).join(', ')}</p>
          {STEPS.includes(o.status) && (
            <div className="steps" aria-hidden="true">
              {STEPS.map((s, n) => (
                <i key={s} className={n <= STEPS.indexOf(o.status) ? 'on' : ''} />
              ))}
            </div>
          )}
        </article>
      ))}

      {menu.categories.map((c) => (
        <section key={c.id}>
          <h2>{c.name}</h2>
          {c.items.map((item) => (
            <div key={item.id} className="item">
              {item.image_url && <img src={item.image_url} alt="" />}
              <div>
                <h3>{item.name}</h3>
                {item.description && <p>{item.description}</p>}
                <span className="num">{item.is_available ? money(item.price_cents, currency) : 'Sold out'}</span>
              </div>
              {item.is_available && (
                <button className="round" onClick={() => add(item)} aria-label={`Add ${item.name}`}>
                  +
                </button>
              )}
            </div>
          ))}
        </section>
      ))}

      {cart.length > 0 && (
        <div className="bar">
          <button className="wide split" onClick={() => setCartOpen(true)}>
            <span>View order · {count}</span>
            <span className="num">{money(total, currency)}</span>
          </button>
        </div>
      )}

      {cartOpen && cart.length > 0 && (
        <div className="sheet" role="dialog" aria-label="Your order">
          <div>
            <header>
              <h2>Your order</h2>
              <button className="text" onClick={() => setCartOpen(false)}>
                Close
              </button>
            </header>
            {cart.map((l) => (
              <div key={l.key} className="line">
                <div>
                  {l.item.name}
                  {l.label && <p>{l.label}</p>}
                </div>
                <div className="stepper num">
                  <button onClick={() => change(l.key, -1)} aria-label={`One less ${l.item.name}`}>
                    −
                  </button>
                  <span>{l.quantity}</span>
                  <button onClick={() => change(l.key, 1)} aria-label={`One more ${l.item.name}`}>
                    +
                  </button>
                </div>
              </div>
            ))}
            <textarea rows={1} value={notes} maxLength={500} placeholder="Note for the kitchen" onChange={(e) => setNotes(e.target.value)} />
            {error && <p className="error">{error}</p>}
            <button className="wide split" disabled={sending} onClick={placeOrder}>
              <span>{sending ? 'Sending…' : 'Place order'}</span>
              <span className="num">{money(total, currency)}</span>
            </button>
            <p className="foot">Pay at the counter.</p>
          </div>
        </div>
      )}

      {picking && (
        <Picker
          item={picking}
          currency={currency}
          onClose={() => setPicking(undefined)}
          onAdd={(line) => {
            addLine(line)
            setPicking(undefined)
          }}
        />
      )}
    </main>
  )
}

function Picker({
  item,
  currency,
  onAdd,
  onClose,
}: {
  item: MenuItem
  currency: string
  onAdd: (line: Line) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const groups = activeGroups(item)
  const min = (g: ModifierGroup) => Math.max(g.min_selected ?? 0, g.required ? 1 : 0)
  const max = (g: ModifierGroup) => g.max_selected ?? 0
  const valid = groups.every((g) => (chosen[g.id]?.length ?? 0) >= min(g))

  const toggle = (g: ModifierGroup, id: string) => {
    const now = chosen[g.id] ?? []
    if (now.includes(id)) setChosen({ ...chosen, [g.id]: now.filter((x) => x !== id) })
    else if (max(g) === 1) setChosen({ ...chosen, [g.id]: [id] })
    else if (now.length < max(g)) setChosen({ ...chosen, [g.id]: [...now, id] })
  }

  const picked = groups.flatMap((g) => g.options.filter((o) => chosen[g.id]?.includes(o.id)))
  const price = item.price_cents + picked.reduce((sum, o) => sum + o.price_delta, 0)

  const submit = () => {
    const selections = groups
      .filter((g) => chosen[g.id]?.length)
      .map((g) => ({ group_id: g.id, options: chosen[g.id].map((id) => ({ option_id: id, quantity: 1 })) }))
    onAdd({
      key: `${item.id}:${JSON.stringify(selections)}`,
      item,
      quantity: 1,
      selections,
      label: picked.map((o) => o.name).join(', '),
      unitCents: price,
    })
  }

  return (
    <div className="sheet" role="dialog" aria-label={item.name}>
      <div>
        {item.image_url && <img src={item.image_url} alt="" />}
        <header>
          <h2>{item.name}</h2>
          <button className="text" onClick={onClose}>
            Close
          </button>
        </header>
        {groups.map((g) => (
          <fieldset key={g.id}>
            <legend>
              {g.name}
              {min(g) > 0 && ' (required)'}
            </legend>
            {g.options
              .filter((o) => o.active !== false)
              .map((o) => (
                <label key={o.id} className="option">
                  <input type="checkbox" checked={chosen[g.id]?.includes(o.id) ?? false} onChange={() => toggle(g, o.id)} />
                  <span>{o.name}</span>
                  {o.price_delta !== 0 && <span className="num soft">+{money(o.price_delta, currency)}</span>}
                </label>
              ))}
          </fieldset>
        ))}
        <button className="wide split" disabled={!valid} onClick={submit}>
          <span>Add to order</span>
          <span className="num">{money(price, currency)}</span>
        </button>
      </div>
    </div>
  )
}
