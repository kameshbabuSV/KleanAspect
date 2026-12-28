import { Plus, Sparkles, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { dismissedSuggestions, dismissSuggestion, suggestSubscriptions, type SubSuggestion } from '../lib/subSuggest'
import { useStore } from '../store/AppStore'
import { SubscriptionFormModal } from './forms'
import { Button, Card, CardHeader } from './ui'

const per: Record<SubSuggestion['cycle'], string> = { monthly: 'a month', quarterly: 'a quarter', 'half-yearly': 'every 6 months', yearly: 'a year' }

/** "Found in your UPI payments": services paid by UPI that aren't tracked as subscriptions yet. */
export function SubscriptionSuggestions({ className }: { className?: string }) {
  const { data, today } = useStore()
  const [dismissed, setDismissed] = useState(dismissedSuggestions)
  const [adding, setAdding] = useState<SubSuggestion | null>(null)
  const list = useMemo(() => suggestSubscriptions(data, today, dismissed), [data, today, dismissed])
  if (!list.length && !adding) return null

  const notOne = (s: SubSuggestion) => {
    dismissSuggestion(s.key)
    setDismissed(dismissedSuggestions())
  }

  return (
    <>
      {list.length > 0 && (
        <Card className={className}>
          <CardHeader
            title={`Found in your UPI payments: ${list.length} possible subscription${list.length > 1 ? 's' : ''}`}
            subtitle="Add them to get a reminder before each renewal and see what they cost a year."
            icon={Sparkles}
          />
          <ul className="divide-y divide-slate-100">
            {list.map((s) => (
              <li key={s.key} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-slate-900">
                    {s.name} <span className="font-normal text-slate-600">· {money(s.price)} {per[s.cycle]}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {s.count === 1 ? 'Paid' : `${s.count} payments, last`} on {formatDate(s.last)} · next likely {formatDate(s.next)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" icon={Plus} onClick={() => setAdding(s)}>
                    Add
                  </Button>
                  <Button size="sm" variant="ghost" icon={X} onClick={() => notOne(s)}>
                    Not a subscription
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {adding && (
        <SubscriptionFormModal
          key={adding.key}
          open
          prefill={{ name: adding.name, category: adding.category, price: adding.price, billingCycle: adding.cycle, nextRenewalDate: adding.next, paymentMethod: 'upi', notes: 'Found in UPI payments.' }}
          onClose={() => setAdding(null)}
        />
      )}
    </>
  )
}
