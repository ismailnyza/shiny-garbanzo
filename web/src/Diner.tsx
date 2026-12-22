import { useCallback, useEffect, useRef, useState } from 'react'
import { api, liveSocket, money, uuid } from './api'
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

const activeGroups = (item: MenuItem) =>
  (item.options_config?.modifier_groups ?? []).filter((g) => g.active !== false)

export function Diner({ qrToken }: { qrToken: string }) {
  const [scan, setScan] = useState<Scan>()
  const [menu, setMenu] = useState<Menu>()
  const [orders, setOrders] = useState<Order[]>([])
  const [cart, setCart] = useState<Line[]>([])
  const [picking, setPicking] = useState<MenuItem>()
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
      setNotes('')
      refreshOrders()
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <main className="diner">
      <header>
        <h1>{scan.restaurant.name}</h1>
        <span>Table {scan.table_code}</span>
      </header>

      {orders.length > 0 && (
        <section className="card">
          <h2>Your table's orders</h2>
          {orders.map((o) => (
            <div key={o.id} className="row">
              <span>{o.items.map((i) => `${i.quantity}× ${i.name_snapshot}`).join(', ')}</span>
              <strong>{statusText[o.status]}</strong>
            </div>
          ))}
        </section>
      )}

      {menu.categories.map((c) => (
        <section key={c.id}>
          <h2>{c.name}</h2>
          {c.items.map((item) => (
            <div key={item.id} className="card row">
              {item.image_url && <img src={item.image_url} alt="" />}
              <div className="grow">
                <strong>{item.name}</strong>
                {item.description && <p>{item.description}</p>}
                <span>{money(item.price_cents, currency)}</span>
              </div>
              <button disabled={!item.is_available} onClick={() => add(item)} aria-label={`Add ${item.name}`}>
                {item.is_available ? 'Add' : 'Sold out'}
              </button>
            </div>
          ))}
        </section>
      ))}

      {cart.length > 0 && (
        <section className="card" id="cart">
          <h2>Your order</h2>
          {cart.map((l) => (
            <div key={l.key} className="row">
              <div className="grow">
                {l.item.name}
                {l.label && <p>{l.label}</p>}
              </div>
              <button className="quiet" onClick={() => change(l.key, -1)} aria-label={`One less ${l.item.name}`}>
                −
              </button>
              <span>{l.quantity}</span>
              <button className="quiet" onClick={() => change(l.key, 1)} aria-label={`One more ${l.item.name}`}>
                +
              </button>
            </div>
          ))}
          <textarea value={notes} maxLength={500} placeholder="Note for the kitchen" onChange={(e) => setNotes(e.target.value)} />
          {error && <p className="error">{error}</p>}
          <button className="wide" disabled={sending} onClick={placeOrder}>
            {sending ? 'Sending…' : `Place order · ${money(total, currency)}`}
          </button>
          <p>Pay at the counter.</p>
        </section>
      )}

      {cart.length > 0 && (
        <a className="bar" href="#cart">
          View order · {money(total, currency)}
        </a>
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

  const submit = () => {
    const picked = groups.flatMap((g) => g.options.filter((o) => chosen[g.id]?.includes(o.id)))
    const selections = groups
      .filter((g) => chosen[g.id]?.length)
      .map((g) => ({ group_id: g.id, options: chosen[g.id].map((id) => ({ option_id: id, quantity: 1 })) }))
    onAdd({
      key: `${item.id}:${JSON.stringify(selections)}`,
      item,
      quantity: 1,
      selections,
      label: picked.map((o) => o.name).join(', '),
      unitCents: item.price_cents + picked.reduce((sum, o) => sum + o.price_delta, 0),
    })
  }

  return (
    <div className="sheet" role="dialog" aria-label={item.name}>
      <div>
        <h2>{item.name}</h2>
        {groups.map((g) => (
          <fieldset key={g.id}>
            <legend>
              {g.name}
              {min(g) > 0 && ' (required)'}
            </legend>
            {g.options
              .filter((o) => o.active !== false)
              .map((o) => (
                <label key={o.id}>
                  <input type="checkbox" checked={chosen[g.id]?.includes(o.id) ?? false} onChange={() => toggle(g, o.id)} />
                  <span className="grow">{o.name}</span>
                  {o.price_delta !== 0 && <span>+{money(o.price_delta, currency)}</span>}
                </label>
              ))}
          </fieldset>
        ))}
        <button className="wide" disabled={!valid} onClick={submit}>
          Add to order
        </button>
        <button className="wide quiet" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}
