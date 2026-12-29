import { formatDateLong } from '../lib/dates'
import { money } from '../lib/format'
import { useStore } from '../store/AppStore'
import type { Payment } from '../types'
import { useConfirm } from './ui'

/**
 * Taking back payments recorded by mistake ("marked paid by accident"), after a confirmation that says what
 * else changes. `const [askRemove, dialog] = useRemovePayments()`, then askRemove(payments, 'Car EMI').
 */
export function useRemovePayments() {
  const { data, removePayments } = useStore()
  const [confirm, dialog] = useConfirm()
  const ask = (payments: Payment[], name: string) => {
    if (!payments.length) return
    const one = payments.length === 1
    const total = payments.reduce((s, p) => s + p.amount, 0)
    const sub = payments[0].itemKind === 'subscription'
    const matched = data.upiTransactions.some((t) => t.linkedPaymentId && payments.some((p) => p.id === t.linkedPaymentId))
    const receipts = payments.some((p) => p.receipt)
    confirm({
      title: one ? 'Remove this payment?' : `Remove these ${payments.length} payments?`,
      message: (
        <div className="space-y-2">
          <p>
            {one ? `${money(total)} paid on ${formatDateLong(payments[0].paidOn)}` : `${money(total)} in ${payments.length} payments`} for {name} will be removed, as if{' '}
            {one ? 'it was' : 'they were'} never recorded.
          </p>
          <p>
            {sub ? 'If it was the latest renewal, the next renewal moves back one cycle.' : 'That due date goes back to unpaid.'}
            {matched ? ' The UPI payment it was matched to counts as everyday UPI spending again.' : ''}
            {receipts ? ` The attached receipt${one ? ' is' : 's are'} deleted.` : ''}
          </p>
        </div>
      ),
      confirmLabel: one ? 'Remove payment' : 'Remove payments',
      tone: 'danger',
      onConfirm: () => removePayments(payments.map((p) => p.id)),
    })
  }
  return [ask, dialog] as const
}
