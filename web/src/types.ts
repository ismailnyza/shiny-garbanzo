export type Option = {
  id: string
  name: string
  price_delta: number
  active?: boolean
}

export type ModifierGroup = {
  id: string
  name: string
  required?: boolean
  min_selected?: number
  max_selected?: number
  active?: boolean
  options: Option[]
}

export type MenuItem = {
  id: string
  name: string
  description: string | null
  image_url: string | null
  price_cents: number
  is_available: boolean
  options_config?: { modifier_groups?: ModifierGroup[] }
}

export type Menu = {
  restaurant_name: string
  categories: { id: string; name: string; items: MenuItem[] }[]
}

export type Scan = {
  session_token: string
  restaurant: { name: string; currency: string }
  table_code: string
  theme: { primary_color: string }
}

export type OrderItem = {
  name_snapshot: string
  quantity: number
  selected_options?: { modifier_groups?: { options: { option_name: string; quantity: number }[] }[] }
}

export type Order = {
  id: string
  session_id: string
  table_code: string
  status: 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED'
  total_cents: number
  notes: string | null
  created_at: string
  items: OrderItem[]
}

export function optionSummary(item: OrderItem) {
  return (item.selected_options?.modifier_groups ?? [])
    .flatMap((g) => g.options)
    .map((o) => (o.quantity > 1 ? `${o.option_name} ×${o.quantity}` : o.option_name))
    .join(', ')
}
