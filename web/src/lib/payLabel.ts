import type { Bill } from '../types'

/**
 * The button on a bill that's due. "Pay" only when the bill has the payee's UPI ID, because then it can open
 * the UPI app with the amount filled in. Otherwise the app only records the payment, so it says so.
 */
export const payLabel = (bill: Pick<Bill, 'payeeUpiId'>, partial = false) =>
  bill.payeeUpiId ? (partial ? 'Pay rest' : 'Pay') : partial ? 'Mark rest paid' : 'Mark as paid'
