import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, liveSocket, money } from './api'
import { optionSummary, type Order } from './types'

type Restaurant = { id: string; name: string; currency: string }
type Today = { order_count: number; sales_cents: number; currency: string }
type Session = { id: string; table_code: string; pending_order_count: number }

const OPEN = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'] as const
const NEXT: Partial<Record<Order['status'], { status: Order['status']; label: string }>> = {
  PENDING: { status: 'ACCEPTED', label: 'Accept' },
  ACCEPTED: { status: 'PREPARING', label: 'Start preparing' },
  PREPARING: { status: 'READY', label: 'Mark ready' },
  READY: { status: 'COMPLETED', label: 'Mark served' },
}

const STATE: Partial<Record<Order['status'], string>> = {
  PENDING: 'New order',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready to serve',
}

function load(key: string) {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode: the login just won't survive a reload.
  }
}

export function Kitchen() {
  const [token, setToken] = useState(() => load('token'))
  const [restaurantId, setRestaurantId] = useState(
    () => new URLSearchParams(window.location.search).get('r') ?? load('restaurant'),
  )

  const logout = useCallback(() => {
    save('token', '')
    setToken('')
  }, [])

  if (!token) {
    return (
      <Login
        onLogin={(t) => {
          save('token', t)
          setToken(t)
        }}
      />
    )
  }
  if (!restaurantId) {
    return (
      <PickRestaurant
        token={token}
        onLogout={logout}
        onPick={(id) => {
          save('restaurant', id)
          setRestaurantId(id)
        }}
      />
    )
  }
  return <Board token={token} restaurantId={restaurantId} onLogout={logout} />
}

function Login({ onLogin }: { onLogin: (token: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="center"
      onSubmit={(e) => {
        e.preventDefault()
        api<{ access_token: string }>('/auth/login', { method: 'POST', body: { email, password } })
          .then((r) => onLogin(r.access_token))
          .catch((err: Error) => setError(err.message))
      }}
    >
      <h1>Kitchen login</h1>
      <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <button className="wide">Log in</button>
    </form>
  )
}

function PickRestaurant({ token, onPick, onLogout }: { token: string; onPick: (id: string) => void; onLogout: () => void }) {
  const [list, setList] = useState<Restaurant[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<Restaurant[]>('/restaurants', { token })
      .then(setList)
      .catch((e: ApiError) => {
        if (e.status === 401) onLogout()
        else setError(e.status === 403 ? 'Staff: open the kitchen link your manager gave you.' : e.message)
      })
  }, [token, onLogout])
  return (
    <main className="center">
      <h1>Choose a restaurant</h1>
      {error && <p className="error">{error}</p>}
      {list?.map((r) => (
        <button key={r.id} className="wide" onClick={() => onPick(r.id)}>
          {r.name}
        </button>
      ))}
      <button className="wide quiet" onClick={onLogout}>
        Log out
      </button>
    </main>
  )
}

function beep(context: AudioContext) {
  const osc = context.createOscillator()
  osc.frequency.value = 880
  osc.connect(context.destination)
  osc.start()
  osc.stop(context.currentTime + 0.4)
}

function Board({ token, restaurantId, onLogout }: { token: string; restaurantId: string; onLogout: () => void }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [tables, setTables] = useState<Session[]>([])
  const [today, setToday] = useState<Today>()
  const [error, setError] = useState('')
  const [sound, setSound] = useState(false)
  const audio = useRef<AudioContext>()
  const base = `/restaurants/${restaurantId}`

  const fail = useCallback(
    (e: ApiError) => {
      if (e.status === 401) onLogout()
      else setError(e.message)
    },
    [onLogout],
  )

  const refresh = useCallback(async () => {
    try {
      const lists = await Promise.all(OPEN.map((s) => api<Order[]>(`${base}/orders?status=${s}&per_page=100`, { token })))
      setOrders(lists.flat().sort((a, b) => a.created_at.localeCompare(b.created_at)))
      setTables(await api<Session[]>(`${base}/sessions?status=ACTIVE&per_page=100`, { token }))
      setError('')
      // Sales are for owners only, so staff get a 403 here.
      api<Today>(`${base}/stats/today`, { token })
        .then(setToday)
        .catch(() => {})
    } catch (e) {
      fail(e as ApiError)
    }
  }, [base, token, fail])

  useEffect(() => {
    refresh()
    const stop = liveSocket(
      `/ws/restaurants/${restaurantId}`,
      (type) => {
        if (type === 'order_created' && audio.current) beep(audio.current)
        refresh()
      },
      ['bearer', token],
    )
    // Covers events missed while the socket was down.
    const timer = window.setInterval(refresh, 20000)
    return () => {
      stop()
      window.clearInterval(timer)
    }
  }, [restaurantId, token, refresh])

  const setStatus = (order: Order, status: Order['status']) =>
    api(`${base}/orders/${order.id}/status`, { method: 'PATCH', token, body: { status } }).then(refresh).catch(fail)

  const closeTable = (s: Session) => {
    const warning = s.pending_order_count ? ' It still has open orders.' : ''
    if (!window.confirm(`Clear table ${s.table_code} for the next guests?${warning}`)) return
    api(`${base}/sessions/${s.id}/close`, { method: 'POST', token, body: { force: true } }).then(refresh).catch(fail)
  }

  return (
    <main className="kitchen">
      <header>
        <h1>Orders</h1>
        {today && (
          <>
            <div className="stat num">
              <strong>{today.order_count}</strong>
              <span>Orders today</span>
            </div>
            <div className="stat num">
              <strong>{money(today.sales_cents, today.currency)}</strong>
              <span>Sales today</span>
            </div>
          </>
        )}
        <div className="tools">
          <button
            className="quiet"
            onClick={() => {
              // Browsers only allow audio after a tap.
              audio.current = sound ? undefined : new AudioContext()
              if (audio.current) beep(audio.current)
              setSound(!sound)
            }}
          >
            Sound {sound ? 'on' : 'off'}
          </button>
          <button className="quiet" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>
      {error && <p className="error">{error}</p>}
      {orders.length === 0 && <p className="empty">No open orders.</p>}
      <div className="grid">
        {orders.map((o) => (
          <article key={o.id} className={`ticket ${o.status.toLowerCase()}`}>
            <header>
              <strong>Table {o.table_code}</strong>
              <span className="num soft">{new Date(o.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </header>
            <p className="state">{STATE[o.status]}</p>
            <ul>
              {o.items.map((i, n) => (
                <li key={n}>
                  {i.quantity}× {i.name_snapshot}
                  {optionSummary(i) && <p>{optionSummary(i)}</p>}
                </li>
              ))}
            </ul>
            {o.notes && <p className="note">{o.notes}</p>}
            <button className={o.status === 'PENDING' ? 'wide' : 'wide quiet'} onClick={() => setStatus(o, NEXT[o.status]!.status)}>
              {NEXT[o.status]!.label}
            </button>
            {(o.status === 'PENDING' || o.status === 'ACCEPTED') && (
              <button className="text" onClick={() => window.confirm('Cancel this order?') && setStatus(o, 'CANCELLED')}>
                Cancel order
              </button>
            )}
          </article>
        ))}
      </div>
      {tables.length > 0 && (
        <section className="tables">
          <h2>Occupied tables</h2>
          {tables.map((s) => (
            <button key={s.id} className="quiet" onClick={() => closeTable(s)}>
              Clear {s.table_code}
            </button>
          ))}
        </section>
      )}
    </main>
  )
}
