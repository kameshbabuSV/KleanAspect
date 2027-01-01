import { reviewerData } from '../lib/reviewer'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createEmptyData, createMockData } from '../data/mock'
import { addDays, dayOfMonth, todayISO } from '../lib/dates'
import { amountOn, autoInstalmentId, autoInstalments } from '../lib/sip'
import { newId } from '../lib/format'
import { timezoneForCurrency } from '../lib/locale'
import { previousRenewal, renewalDayOf, renewed } from '../lib/recurrence'
import { pastDueDates, pastRenewals, syncOccurrences } from '../lib/selectors'
import { canSetUpiFor, owerFor } from '../lib/settle'
import { upiIdIn } from '../lib/matching'
import type { SavingsLink } from '../lib/savingsMatch'
import { everyOf, monthOf, planFor, planToUpi, type PlanCategory, type SubGroup } from '../lib/plan'
import { useAuth } from './Auth'
import { apiAvailable, ApiError } from '../lib/api'
import { deleteReceipt } from '../lib/receipts'
import { fetchData, pushChanges } from './sync'
import { diff, mergeDeviceData } from './syncDiff'
import { useProfileSession } from './ProfileGate'
import { baseKey, cacheKey, changePinRemote, hashPin, PinError, readBase, readCache, roleOf, visibleTo } from './profiles'
import type {
  ProfileAppearance,
  MonthPlan,
  Subcategory,
  HouseholdDocument,
  AppData,
  CurrencyCode,
  DashboardScope,
  Bill,
  BillStatus,
  CustomReminder,
  Income,
  FuelLog,
  MaintenanceRecord,
  SavingsGoal,
  Vehicle,
  VehicleDocument,
  Id,
  ISODate,
  Ownership,
  Payment,
  PaymentMethod,
  ReminderResolution,
  SavingsGoalStatus,
  SavingsTransaction,
  SettleEntry,
  Settings,
  Subscription,
  SubscriptionStatus,
  User,
  ReceiptFile,
  UpiCategory,
  UpiTransaction,
  MerchantMapping,
  ReviewStatus,
} from '../types'

// Holds the opened profile's data. Real logins sync it with the API (see sync.ts); the demo
// sign-in keeps it in this browser.

export type ProfileInput = Pick<User, 'name' | 'color' | 'avatar' | 'salary' | 'relationship'> & { email?: string }

export type ResponsibleKind = 'bills' | 'subscriptions' | 'vehicles' | 'savingsGoals'

export type SavingsGoalInput = Omit<SavingsGoal, 'id' | 'createdOn' | 'createdByUserId' | 'status'>
export type VehicleInput = Omit<Vehicle, 'id' | 'createdByUserId'>

export type BillInput = Omit<Bill, 'id' | 'createdOn' | 'createdByUserId'>
export type SubscriptionInput = Omit<Subscription, 'id' | 'createdOn' | 'createdByUserId' | 'priceHistory'>

export interface PaymentInput {
  occurrenceId: Id
  amount: number
  paidOn: ISODate
  method?: PaymentMethod
  paidByUserId: Id
  note?: string
  /** For variable bills: the actual billed amount for this period. */
  actualAmount?: number
  receipt?: ReceiptFile
  /** Settle up: the member who owes the payer for this payment. */
  onBehalfOfUserId?: Id
  /** The imported UPI payment this was paid with: linked, so the money counts once. */
  upiTransactionId?: Id
}

/** A Settle up line as entered in a form. */
export type SettleEntryInput = Omit<SettleEntry, 'id' | 'createdByUserId' | 'createdAt' | 'query'>
/** 'se:<entry id>' or 'p:<payment id>' (see lib/settle). */
export type OwingKey = string

/** A UPI row ready to save (from an import preview or the manual form). */
export type DocumentInput = Omit<HouseholdDocument, 'id' | 'createdOn'>
export type IncomeInput = Omit<Income, 'id' | 'createdOn' | 'ownerUserId'>
export type UpiTransactionInput = Omit<UpiTransaction, 'id' | 'createdAt' | 'importBatchId'>
/** An imported row, plus who it was for (when that's someone other than the payer it goes to Settle up). */
export type UpiImportRow = UpiTransactionInput & { forUserId?: Id; savingsLink?: SavingsLink }

/** A goal with a target completes itself once saved, and opens again if it drops below; SIPs and goals without a target don't. */
function goalsAfter(goals: SavingsGoal[], txs: SavingsTransaction[], goalId: Id): SavingsGoal[] {
  const saved = txs.filter((t) => t.goalId === goalId).reduce((sum, t) => sum + (t.type === 'contribution' ? t.amount : -t.amount), 0)
  return goals.map((g) => {
    if (g.id !== goalId || g.targetAmount <= 0) return g
    if (g.status === 'active' && saved >= g.targetAmount) return { ...g, status: 'completed' as const }
    if (g.status === 'completed' && saved < g.targetAmount) return { ...g, status: 'active' as const }
    return g
  })
}

/**
 * A UPI payment went into savings: it is linked to an instalment already recorded, or recorded as a new one on the
 * goal. Either way the money counts once, as saved, and the payment is sorted as a SIP / investment.
 */
function withSavingsLink(s: AppData, tx: UpiTransaction, link: SavingsLink): AppData {
  // A payment stands for one entry: an earlier link of it goes.
  let txs = s.savingsTransactions.map((e) => (e.upiTransactionId === tx.id ? { ...e, upiTransactionId: undefined } : e))
  let goals = s.savingsGoals
  if ('entryId' in link) {
    const entry = txs.find((e) => e.id === link.entryId)
    if (!entry || entry.upiTransactionId) return s
    txs = txs.map((e) => (e.id === link.entryId ? { ...e, upiTransactionId: tx.id } : e))
  } else {
    if (!goals.some((g) => g.id === link.goalId)) return s
    txs = [...txs, { id: newId('t'), goalId: link.goalId, type: 'contribution', amount: tx.amount, date: tx.date, byUserId: tx.paidByUserId, note: tx.note, upiTransactionId: tx.id }]
    goals = goalsAfter(goals, txs, link.goalId)
  }
  const sorted = tx.category === 'sip' && tx.reviewStatus === 'confirmed'
  return {
    ...s,
    savingsTransactions: txs,
    savingsGoals: goals,
    upiTransactions: sorted
      ? s.upiTransactions
      : s.upiTransactions.map((t) => (t.id === tx.id ? { ...t, category: 'sip', reviewStatus: 'confirmed', subcategoryId: t.category === 'sip' ? t.subcategoryId : undefined, categorySource: 'manual', categoryReason: undefined } : t)),
  }
}

/** Sets who UPI payments were for: adds, re-points or removes their Settle up entries. */
/**
 * After a UPI payment is linked to a bill payment, the bill learns the payee's UPI ID (when it has none), so next
 * month's payment is recognised by it whatever the statement calls it ("PAYMENTMonth", a nickname…).
 */
function learnPayees(s: AppData, links: { paymentId: Id; tx: Pick<UpiTransaction, 'merchantRaw'> }[]): Bill[] {
  let bills = s.bills
  for (const { paymentId, tx } of links) {
    const p = s.payments.find((x) => x.id === paymentId)
    const upiId = upiIdIn(tx.merchantRaw)
    if (!p || p.itemKind !== 'bill' || !upiId) continue
    bills = bills.map((b) => (b.id === p.itemId && !b.payeeUpiId ? { ...b, payeeUpiId: upiId } : b))
  }
  return bills
}

function applyUpiFor(s: AppData, ids: Id[], forUserId: Id, now: string) {
  const set = new Set(ids)
  const removed: SettleEntry[] = []
  let entries = s.settleEntries
  let changed = 0
  for (const t of s.upiTransactions) {
    if (!set.has(t.id) || !canSetUpiFor(t)) continue
    const existing = entries.find((e) => e.upiTransactionId === t.id && e.kind === 'expense')
    if (forUserId === t.paidByUserId) {
      if (!existing) continue
      removed.push(existing)
      entries = entries.filter((e) => e.id !== existing.id)
    } else if (existing) {
      if (existing.forUserId === forUserId) continue
      // A different person is a new claim, so a query on the old one no longer applies.
      entries = entries.map((e) => (e.id === existing.id ? { ...e, forUserId, query: undefined } : e))
    } else {
      entries = [...entries, upiSettleEntry(t, forUserId, s.currentUserId, now)]
    }
    changed++
  }
  return { entries, removed, changed }
}

/** Every active person's salary as it is now (people without one set are left out). */
function salarySnapshot(s: AppData): MonthPlan['salaries'] {
  const active = s.household?.members.filter((m) => m.status === 'active').map((m) => m.userId)
  return s.users.filter((u) => u.salary !== undefined && u.salary !== null && (!active || active.includes(u.id))).map((u) => ({ userId: u.id, amount: u.salary! }))
}

/** The month's plan doesn't hold today's salaries yet. */
function needsSalarySnapshot(s: AppData, month: string): boolean {
  const now = salarySnapshot(s)
  const own = s.monthPlans.find((p) => p.id === month)
  if (!own && !now.length && !s.monthPlans.length) return false
  const key = (list: MonthPlan['salaries']) => list.map((x) => `${x.userId}:${x.amount}`).sort().join('|')
  return !own || key(own.salaries) !== key(now)
}

/** The Settle up entry for a UPI payment made for someone else. */
function upiSettleEntry(t: UpiTransaction, forUserId: Id, createdBy: Id, now: string): SettleEntry {
  return {
    id: newId('se'),
    kind: 'expense',
    title: t.merchantNormalised || t.merchantRaw,
    amount: t.amount,
    date: t.date,
    paidByUserId: t.paidByUserId,
    forUserId,
    method: 'upi',
    note: t.upiReference ? `UPI ref ${t.upiReference}` : undefined,
    createdByUserId: createdBy,
    createdAt: now,
    upiTransactionId: t.id,
  }
}

/** Where this device's data stands against the server. "local" = demo sign-in, nothing is synced. */
/**
 * Keeps a copy in this browser. If storage is full, the app carries on: the copy in memory and the
 * server still have everything, only reopening the app offline would show older data.
 */
function keepCopy(key: string, data: AppData) {
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch (e) {
    console.warn(`Couldn't keep a copy in this browser (${key})`, e)
  }
}

export type SyncStatus = 'local' | 'synced' | 'saving' | 'offline' | 'error'

export interface SyncInfo {
  status: SyncStatus
  /** Why the last save failed, for "error". */
  message?: string
  /** Try to save / refresh now. */
  retry(): void
}

interface Store {
  today: ISODate
  sync: SyncInfo
  /** The login's data as the opened profile may see it (other people's private items left out). */
  raw: AppData
  /** Same as `raw`. */
  data: AppData
  /** The admin (the login's first profile) manages people and household settings. */
  isAdmin: boolean
  /** Back to the profile picker. */
  switchProfile(): void
  /** This profile's dashboard focus (kept on this device). */
  dashboardScope: DashboardScope
  setDashboardScope(scope: DashboardScope): void
  /** Changes the open profile's own PIN. Throws PinError("wrong-pin") if the current PIN is wrong. */
  changeMyPin(currentPin: string, pin: string): Promise<void>
  /** `paidPast`: record every due date before today as paid on that date (a new user catching up on last month). */
  saveBill(input: BillInput, id?: Id, opts?: { paidPast?: boolean }): Id
  setBillStatus(id: Id, status: BillStatus): void
  recordPayment(input: PaymentInput): void
  /**
   * Takes back payments recorded by mistake: the bill period is unpaid again, a subscription's next renewal
   * goes back one cycle (for its latest renewal), a UPI payment it was matched to counts as UPI spending again,
   * and its receipt file is deleted.
   */
  removePayments(ids: Id[]): void
  updateOccurrence(occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate; minimumDue?: number }): void
  /** `paidPast` (new ones): renewals before today recorded as paid on their dates. */
  saveSubscription(input: SubscriptionInput, id?: Id, opts?: { paidPast?: boolean }): Id
  setSubscriptionStatus(id: Id, status: SubscriptionStatus): void
  /** Permanently removes a subscription and its renewal history. */
  deleteSubscription(id: Id): void
  markRenewed(id: Id, payment: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile; paidByUserId?: Id; onBehalfOfUserId?: Id }): void
  /** Attaches (or with null, detaches) a receipt on an existing payment. The payment itself never changes. */
  setPaymentReceipt(paymentId: Id, receipt: ReceiptFile | null): void
  // ---- UPI payments
  /** Saves confirmed rows from a statement import as one batch. Returns how many were saved. */
  importUpiTransactions(fileName: string, rows: UpiImportRow[]): number
  addUpiTransaction(input: UpiTransactionInput): void
  /** Changing the category marks it as chosen by the user. Only the payer can make a row private. */
  updateUpiTransactions(ids: Id[], patch: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string; isPrivate?: boolean; subcategoryId?: string | null }): void
  /** Corrects a saved UPI payment's amount; a Settle up entry or savings instalment linked to it follows. */
  setUpiAmount(id: Id, amount: number): void
  deleteUpiTransactions(ids: Id[]): void
  /** Records a UPI payment as the payment of a bill period or a subscription renewal. */
  linkUpiPayment(txId: Id, target: { kind: 'bill'; occurrenceId: Id } | { kind: 'subscription'; subscriptionId: Id }): void
  /** "Not a bill payment": stop suggesting matches for these UPI payments. */
  dismissUpiMatches(ids: Id[]): void
  /** Sets monthly budgets; a limit of 0 removes that budget. No category = all spending. */
  saveBudgets(entries: { category?: UpiCategory; monthlyLimit: number }[]): void
  /** The household's plan from this month on: an amount per plan category (0 or missing: no plan for it). */
  /** This month's plan from here on: an amount per category, for `every` months (1 when missing). */
  /** `month` ("2026-11"): a past month's own plan; this month's by default. */
  savePlan(lines: Partial<Record<PlanCategory, { amount: number; every?: number }>>, month?: string): void
  /** A UPI payment is the same money as a payment already recorded on a bill or subscription: count it once. */
  linkUpiToPayment(txId: Id, paymentId: Id): void
  /** A UPI payment went into savings: link it to a recorded instalment, or record it as a new one on a goal. */
  linkUpiToSavings(txId: Id, link: SavingsLink): void
  /** The payment wasn't that instalment after all: the link goes, the savings entry stays. */
  unlinkUpiFromSavings(txId: Id): void
  /** Adds a subcategory, or renames / hides / shows one (built-in ones too). */
  saveSubcategory(input: { id?: string; category: SubGroup; name: string; hidden?: boolean }): string
  /** Deletes a subcategory the household added; payments sorted under it keep just their category. */
  deleteSubcategory(id: string): void
  /** A person's monthly take-home (0: no income of their own; undefined: not set). Your own, or anyone's for the admin. */
  setSalary(userId: Id, amount: number | undefined): void
  saveDocument(input: DocumentInput, id?: Id): Id
  deleteDocument(id: Id): void
  saveIncome(input: IncomeInput, id?: Id): Id
  deleteIncome(id: Id): void
  /** Settle up: add or edit a "paid on behalf" or a settle-up payment. Editing clears any query on it. */
  saveSettleEntry(input: SettleEntryInput, id?: Id): Id
  deleteSettleEntry(id: Id): void
  /** The member who owes says a line is wrong; it stops counting until cleared. */
  queryOwing(key: OwingKey, reason: string): void
  /** The payer confirms the line, or the member who raised the query withdraws it. */
  clearOwingQuery(key: OwingKey): void
  /** Who owes the payer for a bill or subscription payment (undefined: nobody). Clears any query. */
  setPaymentOnBehalf(paymentId: Id, userId: Id | undefined): void
  /** Settle up from imported UPI payments: each eligible row becomes "paid on behalf of" `owedBy`. */
  /** Who each UPI payment was for. Someone other than the payer → a Settle up entry; the payer → no entry. */
  setUpiFor(ids: Id[], forUserId: Id): number
  /** Record money received from a member as them paying you back. */
  recordUpiRepayment(txId: Id, fromUserId: Id): void
  /** Remembers merchant → category for future imports, and applies it to rows of that merchant still waiting for review. */
  rememberMerchant(merchantKey: string, category: UpiCategory): void
  updateMerchantMapping(id: Id, patch: Partial<Pick<MerchantMapping, 'category' | 'isActive'>>): void
  deleteMerchantMapping(id: Id): void
  /** Records a contribution or withdrawal. A goal that reaches its target is marked completed. */
  addSavingsTransaction(tx: Omit<SavingsTransaction, 'id'>): void
  /** Removes one entry, e.g. an automatic instalment whose debit failed. */
  deleteSavingsTransaction(id: Id): void
  /** Turns a goal's starting balance into monthly savings on past dates (see `spreadMonthly`), and moves the goal's start back to the first. */
  spreadOpening(txId: Id, parts: { date: ISODate; amount: number }[]): void
  /** Creates or edits a goal. `initialSaved` (new goals only) is recorded as an opening contribution. */
  /** `paidInstalments` (new SIPs and goals): past instalment or monthly-saving dates to record. */
  saveSavingsGoal(input: SavingsGoalInput, id?: Id, initialSaved?: number, paidInstalments?: ISODate[]): Id
  /** Records a SIP's latest market value. */
  updateSipValue(id: Id, value: number): void
  saveVehicle(input: VehicleInput, id?: Id): Id
  /** Adding fuel or a service moves the vehicle's odometer forward if the entry's reading is higher. */
  addFuelLog(log: Omit<FuelLog, 'id'>): void
  addMaintenance(record: Omit<MaintenanceRecord, 'id'>): void
  saveVehicleDocument(doc: Omit<VehicleDocument, 'id'>, id?: Id): void
  setGoalStatus(id: Id, status: SavingsGoalStatus): void
  resolveReminder(id: string, resolution: ReminderResolution | null): void
  addCustomReminder(r: Omit<CustomReminder, 'id' | 'ownerUserId'>): void
  updateSettings(patch: Partial<Settings>): void
  /** Edits the current profile. The admin may also change the currency (which moves the time zone to that currency's default). */
  /** The open profile has finished or skipped the product tour. */
  markTourSeen(): void
  /** The opened profile's reminder choices (time, lock-screen amounts, email). */
  updateReminderPrefs(patch: Partial<Pick<User, 'reminderTime' | 'hideNotificationAmounts' | 'emailDigest'>>): void
  /** Saves the current person's look; it follows them to every device. */
  setAppearance(appearance: ProfileAppearance): void
  updateProfile(input: { profile: Partial<Pick<User, 'relationship' | 'email' | 'upiId'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }): void
  renameHousehold(name: string): void
  /** Changes who is responsible for a bill, subscription, vehicle or savings goal (not for private ones). */
  setResponsible(kind: ResponsibleKind, id: Id, userId: Id): void
  /** Transfers ownership of a bill, subscription, vehicle or savings goal to another member. */
  setOwner(kind: ResponsibleKind, id: Id, userId: Id): void
  // Permanent deletes. The UI confirms first and only offers them to the record's owner.
  deleteBill(id: Id): void
  deleteSavingsGoal(id: Id): void
  deleteVehicle(id: Id): void
  deleteFuelLog(id: Id): void
  deleteMaintenance(id: Id): void
  deleteVehicleDocument(id: Id): void
  deleteCustomReminder(id: Id): void
  /** Admin only: removes a member's profile. Their shared items pass to the admin; their private items are deleted. */
  removeMember(userId: Id): void
  resetDemo(): void
}

const StoreContext = createContext<Store | null>(null)

/** How often an open app checks the server for changes made on other devices. */
const REFRESH_MS = 60_000
const RETRY_MS = 15_000

/**
 * Real logins used to keep one copy per login; now each profile has its own (they see different
 * private items). The admin's profile inherits the old copy, including edits not yet sent.
 */
function adoptOldCopy(accountId: Id, profileId: Id) {
  const old = localStorage.getItem(cacheKey(accountId))
  if (old && !localStorage.getItem(cacheKey(accountId, profileId))) {
    localStorage.setItem(cacheKey(accountId, profileId), old)
    const oldBase = localStorage.getItem(baseKey(accountId))
    if (oldBase) localStorage.setItem(baseKey(accountId, profileId), oldBase)
  }
  localStorage.removeItem(cacheKey(accountId))
  localStorage.removeItem(baseKey(accountId))
}

/** Holds the opened profile's data. Re-mount it (via `key`) when the login or profile changes. */
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const { session, mode, reviewer } = useAuth()
  const profile = useProfileSession()
  const profileId = profile.profileId
  const accountId = session?.accountId ?? 'signed-out'
  const email = session?.email ?? ''
  const seed = session?.seed ?? 'empty'
  // Real sign-ins keep their data on the server; the demo sign-in keeps it in this browser only.
  const remote = mode === 'supabase' && apiAvailable && !!session
  // Real logins: one copy per profile. Demo: one copy holds every profile (filtered for display).
  const dataKey = remote ? cacheKey(accountId, profileId) : cacheKey(accountId)
  const syncedKey = baseKey(accountId, profileId)
  const [today] = useState(todayISO)
  const [raw, setRawState] = useState<AppData | null>(() => {
    if (remote) {
      if (profile.isAdmin) adoptOldCopy(accountId, profileId)
      const cached = readCache(dataKey)
      return cached && { ...cached, currentUserId: profileId }
    }
    const local = readCache(dataKey) ?? (seed === 'demo' ? createMockData(today) : createEmptyData(email))
    return { ...local, currentUserId: profileId }
  })
  const [syncState, setSyncState] = useState<{ status: SyncStatus; message?: string }>({ status: remote ? 'synced' : 'local' })
  const [loadError, setLoadError] = useState('')

  /** Actions update the data with a function of the current data (or replace it). */
  const setRaw = useCallback((next: AppData | ((s: AppData) => AppData)) => {
    setRawState((s) => (typeof next === 'function' ? (s ? next(s) : s) : next))
  }, [])

  useEffect(() => {
    if (session && raw) keepCopy(dataKey, raw)
  }, [raw, session, dataKey])

  // ---- sync with the server (real sign-ins only)
  // Latest data for the sync callbacks (which run from timers and events, outside render).
  const rawRef = useRef(raw)
  useLayoutEffect(() => {
    rawRef.current = raw
  }, [raw])
  const replaceData = (data: AppData) => {
    rawRef.current = data
    setRawState(data)
  }
  const baseRef = useRef<AppData | null>(remote ? readBase(syncedKey) : null)
  const busy = useRef(false)
  // Lets syncNow schedule itself again from a timer.
  const again = useRef<() => Promise<void>>(async () => {})
  const timer = useRef<number | undefined>(undefined)

  const setBase = useCallback(
    (data: AppData) => {
      baseRef.current = data
      keepCopy(syncedKey, data)
    },
    [syncedKey],
  )

  const { lock } = profile
  const failed = useCallback((e: unknown) => {
    // The server no longer accepts this profile (expired, or removed by the admin): pick again.
    if (e instanceof ApiError && e.code === 'profile-required') return lock()
    if (!(e instanceof ApiError)) {
      // A problem in this app after the server answered, not a connection problem: say what it was.
      console.error('Sync failed', e)
      return setSyncState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
    }
    // No connection, server down, or signed-out token: keep the changes and try again later.
    const status = e.status
    if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) setSyncState({ status: 'offline', message: e.message })
    else setSyncState({ status: 'error', message: e.message || 'The server refused the change.' })
  }, [lock])

  const syncNow = useCallback(async () => {
    if (!remote || busy.current) return
    busy.current = true
    window.clearTimeout(timer.current)
    try {
      // 1. Send this device's changes first, so a refresh never overwrites them.
      const local = rawRef.current
      const base = baseRef.current
      if (local && base) {
        const changes = diff(base, local)
        if (changes) {
          setSyncState({ status: 'saving' })
          await pushChanges(changes)
          setBase(local)
        }
      }
      // 2. Fetch the server's copy (changes from other devices).
      const before = rawRef.current
      const server = await fetchData()
      if (rawRef.current !== before) {
        // Edited while we were fetching: send that first, then refresh again.
        setSyncState({ status: 'saving' })
        timer.current = window.setTimeout(() => void again.current(), 500)
        return
      }
      if (before && !baseRef.current) {
        // First sync on this device: bring over anything it holds that the server doesn't.
        const merged = mergeDeviceData(server, before)
        setBase(server)
        replaceData(merged.currentUserId === server.currentUserId ? merged : { ...merged, currentUserId: server.currentUserId })
        if (merged !== server) timer.current = window.setTimeout(() => void again.current(), 0)
      } else {
        setBase(server)
        replaceData(server)
      }
      setLoadError('')
      setSyncState({ status: 'synced' })
    } catch (e) {
      failed(e)
      if (!rawRef.current) setLoadError(e instanceof Error ? e.message : "Couldn't load your data.")
      timer.current = window.setTimeout(() => void again.current(), RETRY_MS)
    } finally {
      busy.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replaceData only touches a ref and a state setter
  }, [remote, setBase, failed])
  useEffect(() => {
    again.current = syncNow
  }, [syncNow])

  // Load on start, refresh when the app comes back into view or online, and every minute while open.
  useEffect(() => {
    if (!remote) return
    void syncNow()
    const wake = () => document.visibilityState === 'visible' && void syncNow()
    const tick = window.setInterval(wake, REFRESH_MS)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
    }
  }, [remote, syncNow])

  // Save shortly after each change (a burst of edits goes as one batch).
  useEffect(() => {
    if (!remote || !raw || !baseRef.current || raw === baseRef.current) return
    const t = window.setTimeout(() => void syncNow(), 600)
    return () => window.clearTimeout(t)
  }, [raw, remote, syncNow])

  const stamp = () => new Date().toISOString()
  const isAdmin = profile.isAdmin

  /**
   * A private item belongs to whoever marked it, so its owner and responsible person are them.
   * Only an item's owner may make it private (nobody can hide someone else's bill from them).
   */
  const own = <T extends Ownership>(next: T, existing: T | undefined, me: Id): T => {
    if (!next.isPrivate) return next
    if (existing && !existing.isPrivate && existing.ownerUserId !== me) return { ...next, isPrivate: false }
    return { ...next, ownerUserId: me, responsibleUserId: me }
  }

  /** Deleting payments (with their bill or subscription) also deletes their receipt files from storage. */
  const deleteReceiptsOf = useCallback(
    (keep: (p: Payment) => boolean) => {
      if (!remote) return
      for (const p of rawRef.current?.payments ?? []) if (p.receipt && !keep(p)) void deleteReceipt(p.receipt).catch(() => undefined)
    },
    [remote],
  )

  const saveBill = useCallback(
    (input: BillInput, id?: Id, opts?: { paidPast?: boolean }) => {
      const billId = id ?? newId('b')
      setRaw((s) => {
        const existing = s.bills.find((b) => b.id === billId)
        const bill: Bill = own(
          existing ? { ...existing, ...input } : { ...input, id: billId, createdOn: today, createdByUserId: s.currentUserId },
          existing,
          s.currentUserId,
        )
        const others = s.occurrences.filter((o) => o.billId !== billId)
        const mine = s.occurrences.filter((o) => o.billId === billId)
        const occurrences = syncOccurrences(bill, mine, s.payments, today, !existing, existing?.recurrence.startDate)
        const paidAlready = new Set(s.payments.filter((p) => p.itemId === billId).map((p) => p.occurrenceId))
        // Only the past due dates this save added (the same ones the form listed), never older overdue ones.
        const added = new Set(pastDueDates(bill.recurrence, today, existing?.recurrence.startDate))
        const caughtUp: Payment[] = opts?.paidPast
          ? occurrences
              .filter((o) => added.has(o.dueDate) && !paidAlready.has(o.id))
              .map((o) => ({
                id: newId('p'),
                itemKind: 'bill',
                itemId: billId,
                occurrenceId: o.id,
                amount: o.amountDue,
                paidOn: o.dueDate,
                method: bill.paymentMethod,
                paidByUserId: bill.responsibleUserId ?? s.currentUserId,
                recordedAt: stamp(),
              }))
          : []
        return {
          ...s,
          bills: existing ? s.bills.map((b) => (b.id === billId ? bill : b)) : [...s.bills, bill],
          occurrences: [...others, ...occurrences],
          payments: caughtUp.length ? [...s.payments, ...caughtUp] : s.payments,
        }
      })
      return billId
    },
    [setRaw, today],
  )

  const setBillStatus = useCallback(
    (id: Id, status: BillStatus) => {
      setRaw((s) => {
        const bill = s.bills.find((b) => b.id === id)
        if (!bill) return s
        const next = { ...bill, status }
        const mine = s.occurrences.filter((o) => o.billId === id)
        return {
          ...s,
          bills: s.bills.map((b) => (b.id === id ? next : b)),
          occurrences: [...s.occurrences.filter((o) => o.billId !== id), ...syncOccurrences(next, mine, s.payments, today, false)],
        }
      })
    },
    [setRaw, today],
  )

  const recordPayment = useCallback((input: PaymentInput) => {
    setRaw((s) => {
      const occ = s.occurrences.find((o) => o.id === input.occurrenceId)
      if (!occ) return s
      const payment: Payment = {
        id: newId('p'),
        itemKind: 'bill',
        itemId: occ.billId,
        occurrenceId: occ.id,
        amount: input.amount,
        paidOn: input.paidOn,
        method: input.method,
        paidByUserId: input.paidByUserId,
        note: input.note,
        recordedAt: stamp(),
        receipt: input.receipt,
        onBehalfOfUserId: input.onBehalfOfUserId !== input.paidByUserId ? input.onBehalfOfUserId : undefined,
      }
      const occurrences =
        input.actualAmount !== undefined
          ? s.occurrences.map((o) => (o.id === occ.id ? { ...o, amountDue: input.actualAmount!, estimated: false } : o))
          : s.occurrences
      // The UPI payment it was paid with stops counting as everyday spending.
      const upiTransactions = input.upiTransactionId
        ? s.upiTransactions.map((t) =>
            t.id === input.upiTransactionId && !t.linkedPaymentId
              ? { ...t, linkedPaymentId: payment.id, category: t.category === 'uncategorized' ? 'bills' : t.category, categorySource: t.category === 'uncategorized' ? 'manual' : t.categorySource }
              : t,
          )
        : s.upiTransactions
      const tx = input.upiTransactionId ? s.upiTransactions.find((t) => t.id === input.upiTransactionId) : undefined
      const next = { ...s, occurrences, payments: [...s.payments, payment], upiTransactions }
      return tx ? { ...next, bills: learnPayees(next, [{ paymentId: payment.id, tx }]) } : next
    })
  }, [setRaw])

  const removePayments = useCallback(
    (ids: Id[]) => {
      const gone = new Set(ids)
      deleteReceiptsOf((p) => !gone.has(p.id))
      setRaw((s) => {
        const removed = s.payments.filter((p) => gone.has(p.id))
        if (!removed.length) return s
        const payments = s.payments.filter((p) => !gone.has(p.id))
        // Each renewal taken back moves the next renewal back a cycle, but only while it was the latest one.
        const subscriptions = s.subscriptions.map((sub) => {
          const mine = removed.filter((p) => p.itemKind === 'subscription' && p.itemId === sub.id)
          if (!mine.length) return sub
          const kept = payments.filter((p) => p.itemKind === 'subscription' && p.itemId === sub.id).map((p) => p.paidOn).sort().at(-1)
          const back = mine.filter((p) => !kept || p.paidOn >= kept).length
          let next = sub.nextRenewalDate
          const day = renewalDayOf(sub)
          for (let i = 0; i < back; i++) next = previousRenewal(next, sub.billingCycle, day)
          return back ? { ...sub, nextRenewalDate: next, renewalDay: day } : sub
        })
        const upiTransactions = s.upiTransactions.some((t) => t.linkedPaymentId && gone.has(t.linkedPaymentId))
          ? s.upiTransactions.map((t) => (t.linkedPaymentId && gone.has(t.linkedPaymentId) ? { ...t, linkedPaymentId: undefined } : t))
          : s.upiTransactions
        return { ...s, payments, subscriptions, upiTransactions }
      })
    },
    [setRaw, deleteReceiptsOf],
  )

  const updateOccurrence = useCallback((occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate; minimumDue?: number }) => {
    setRaw((s) => ({
      ...s,
      occurrences: s.occurrences.map((o) =>
        o.id === occurrenceId
          ? { ...o, ...change, minimumDue: 'minimumDue' in change ? change.minimumDue : o.minimumDue, isException: true, estimated: change.amountDue !== undefined ? false : o.estimated }
          : o,
      ),
    }))
  }, [setRaw])

  const saveSubscription = useCallback(
    (input: SubscriptionInput, id?: Id, opts?: { paidPast?: boolean }) => {
      const subId = id ?? newId('s')
      setRaw((s) => {
        const existing = s.subscriptions.find((x) => x.id === subId)
        if (existing) {
          // A new renewal date sets the day it renews on; otherwise the one it had stays.
          const renewalDay = input.nextRenewalDate !== existing.nextRenewalDate ? dayOfMonth(input.nextRenewalDate) : existing.renewalDay
          const priceHistory =
            existing.price !== input.price
              ? [...existing.priceHistory, { effectiveOn: today, price: input.price }]
              : existing.priceHistory
          return {
            ...s,
            subscriptions: s.subscriptions.map((x) => (x.id === subId ? own({ ...existing, ...input, priceHistory, renewalDay }, existing, s.currentUserId) : x)),
          }
        }
        // Catching up: renewals before today recorded as paid on their dates; the next renewal moves past today.
        const past = opts?.paidPast && !input.trialEndsOn ? pastRenewals(input.nextRenewalDate, input.billingCycle, today) : null
        const since = past?.dates[0] && past.dates[0] < today ? past.dates[0] : today
        const sub: Subscription = own(
          {
            ...input,
            ...(past ? { nextRenewalDate: past.next } : {}),
            renewalDay: dayOfMonth(input.nextRenewalDate),
            id: subId,
            createdOn: today,
            createdByUserId: s.currentUserId,
            priceHistory: [{ effectiveOn: since, price: input.price }],
          },
          undefined,
          s.currentUserId,
        )
        const paid: Payment[] = (past?.dates ?? []).map((d) => ({
          id: newId('p'),
          itemKind: 'subscription',
          itemId: subId,
          amount: input.price,
          paidOn: d,
          method: input.paymentMethod,
          paidByUserId: input.responsibleUserId ?? s.currentUserId,
          recordedAt: stamp(),
        }))
        return { ...s, subscriptions: [...s.subscriptions, sub], payments: paid.length ? [...s.payments, ...paid] : s.payments }
      })
      return subId
    },
    [setRaw, today],
  )

  const setSubscriptionStatus = useCallback((id: Id, status: SubscriptionStatus) => {
    setRaw((s) => ({ ...s, subscriptions: s.subscriptions.map((x) => (x.id === id ? { ...x, status } : x)) }))
  }, [setRaw])

  const deleteSubscription = useCallback((id: Id) => {
    deleteReceiptsOf((p) => !(p.itemKind === 'subscription' && p.itemId === id))
    setRaw((s) => ({
      ...s,
      subscriptions: s.subscriptions.filter((x) => x.id !== id),
      payments: s.payments.filter((p) => !(p.itemKind === 'subscription' && p.itemId === id)),
    }))
  }, [setRaw, deleteReceiptsOf])

  const markRenewed = useCallback(
    (id: Id, p: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile; paidByUserId?: Id; onBehalfOfUserId?: Id }) => {
      setRaw((s) => {
        const sub = s.subscriptions.find((x) => x.id === id)
        if (!sub) return s
        const paidBy = p.paidByUserId ?? s.currentUserId
        const payment: Payment = {
          id: newId('p'),
          itemKind: 'subscription',
          itemId: id,
          amount: p.amount,
          paidOn: p.paidOn,
          method: p.method,
          paidByUserId: paidBy,
          recordedAt: stamp(),
          receipt: p.receipt,
          onBehalfOfUserId: p.onBehalfOfUserId !== paidBy ? p.onBehalfOfUserId : undefined,
        }
        return {
          ...s,
          payments: [...s.payments, payment],
          subscriptions: s.subscriptions.map((x) =>
            x.id === id ? renewed(x) : x,
          ),
        }
      })
    },
    [setRaw],
  )

  const addSavingsTransaction = useCallback((tx: Omit<SavingsTransaction, 'id'>) => {
    setRaw((s) => {
      const savingsTransactions = [...s.savingsTransactions, { ...tx, id: newId('t') }]
      return { ...s, savingsTransactions, savingsGoals: goalsAfter(s.savingsGoals, savingsTransactions, tx.goalId) }
    })
  }, [setRaw])

  const saveSavingsGoal = useCallback(
    (input: SavingsGoalInput, id?: Id, initialSaved?: number, paidInstalments?: ISODate[]) => {
      const goalId = id ?? newId('g')
      setRaw((s) => {
        const existing = s.savingsGoals.find((g) => g.id === goalId)
        // Auto-debit SIPs record instalments by themselves from the day they're added (or auto-debit is switched on).
        const fromToday = input.kind === 'sip' && input.autoDebit && (!existing || !existing.autoDebit) ? { recordedThrough: addDays(today, -1) } : {}
        if (existing) return { ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === goalId ? own({ ...existing, ...input, ...fromToday }, existing, s.currentUserId) : g)) }
        const goal: SavingsGoal = own({ ...input, ...fromToday, id: goalId, status: 'active', createdOn: today, createdByUserId: s.currentUserId }, undefined, s.currentUserId)
        const opening: SavingsTransaction[] = initialSaved
          ? [{ id: newId('t'), goalId, type: 'contribution', amount: initialSaved, date: today, byUserId: s.currentUserId, source: 'opening', note: 'Saved before the goal was added' }]
          : []
        // Catching up on a SIP that began before today: its past instalments, each on its own date.
        for (const d of paidInstalments ?? [])
          if (d < today) opening.push({ id: autoInstalmentId(goalId, d), goalId, type: 'contribution', amount: amountOn(goal, d), date: d, byUserId: input.responsibleUserId ?? s.currentUserId })
        if (initialSaved && goal.targetAmount > 0 && initialSaved >= goal.targetAmount) goal.status = 'completed'
        return { ...s, savingsGoals: [...s.savingsGoals, goal], savingsTransactions: [...s.savingsTransactions, ...opening] }
      })
      return goalId
    },
    [setRaw, today],
  )

  const updateSipValue = useCallback(
    (id: Id, value: number) => setRaw((s) => ({ ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === id ? { ...g, currentValue: value, valueUpdatedOn: today } : g)) })),
    [setRaw, today],
  )

  const saveVehicle = useCallback((input: VehicleInput, id?: Id) => {
    const vehicleId = id ?? newId('v')
    setRaw((s) => {
      const existing = s.vehicles.find((v) => v.id === vehicleId)
      if (existing) return { ...s, vehicles: s.vehicles.map((v) => (v.id === vehicleId ? own({ ...existing, ...input }, existing, s.currentUserId) : v)) }
      return { ...s, vehicles: [...s.vehicles, own({ ...input, id: vehicleId, createdByUserId: s.currentUserId }, undefined, s.currentUserId)] }
    })
    return vehicleId
  }, [setRaw])

  // A fuel or service entry with a reading (optional) moves the vehicle's last known reading on.
  const bumpOdometer = (vehicles: Vehicle[], vehicleId: Id, reading?: number | null) =>
    reading ? vehicles.map((v) => (v.id === vehicleId && reading > (v.odometer ?? 0) ? { ...v, odometer: reading } : v)) : vehicles

  const addFuelLog = useCallback((log: Omit<FuelLog, 'id'>) => {
    setRaw((s) => ({ ...s, fuelLogs: [...s.fuelLogs, { ...log, id: newId('f') }], vehicles: bumpOdometer(s.vehicles, log.vehicleId, log.odometer) }))
  }, [setRaw])

  const addMaintenance = useCallback((record: Omit<MaintenanceRecord, 'id'>) => {
    setRaw((s) => ({
      ...s,
      maintenance: [...s.maintenance, { ...record, id: newId('m') }],
      vehicles: bumpOdometer(s.vehicles, record.vehicleId, record.odometer),
    }))
  }, [setRaw])

  const saveVehicleDocument = useCallback((doc: Omit<VehicleDocument, 'id'>, id?: Id) => {
    setRaw((s) =>
      id && s.vehicleDocuments.some((d) => d.id === id)
        ? { ...s, vehicleDocuments: s.vehicleDocuments.map((d) => (d.id === id ? { ...d, ...doc } : d)) }
        : { ...s, vehicleDocuments: [...s.vehicleDocuments, { ...doc, id: newId('d') }] },
    )
  }, [setRaw])

  const setGoalStatus = useCallback((id: Id, status: SavingsGoalStatus) => {
    // Restarting a SIP doesn't back-fill the instalments of the days it was paused or stopped.
    setRaw((s) => ({
      ...s,
      savingsGoals: s.savingsGoals.map((g) => (g.id !== id ? g : status === 'active' && g.status !== 'active' ? { ...g, status, recordedThrough: addDays(today, -1) } : { ...g, status })),
    }))
  }, [setRaw, today])

  const deleteSavingsTransaction = useCallback((id: Id) => {
    setRaw((s) => ({ ...s, savingsTransactions: s.savingsTransactions.filter((t) => t.id !== id) }))
  }, [setRaw])

  const spreadOpening = useCallback((txId: Id, parts: { date: ISODate; amount: number }[]) => {
    setRaw((s) => {
      const opening = s.savingsTransactions.find((t) => t.id === txId)
      if (!opening || !parts.length) return s
      const goalId = opening.goalId
      const added: SavingsTransaction[] = parts.map((p) => ({ id: autoInstalmentId(goalId, p.date), goalId, type: 'contribution', amount: p.amount, date: p.date, byUserId: opening.byUserId }))
      const ids = new Set(added.map((t) => t.id))
      const first = parts[0].date
      return {
        ...s,
        savingsGoals: s.savingsGoals.map((g) => (g.id === goalId && (g.startDate ?? g.createdOn) > first ? { ...g, startDate: first } : g)),
        savingsTransactions: [...s.savingsTransactions.filter((t) => t.id !== txId && !ids.has(t.id)), ...added],
      }
    })
  }, [setRaw])

  // Auto-debit SIPs: record each instalment on its debit date. Runs for the SIPs this profile can see,
  // once the data is here (after the first server load for real sign-ins).
  const synced = !remote || syncState.status === 'synced'
  useEffect(() => {
    if (!raw || !synced) return
    const due = raw.savingsGoals
      .filter((g) => !g.isPrivate || g.ownerUserId === profileId)
      .map((g) => ({ g, dates: autoInstalments(g, raw.savingsTransactions, today) }))
      .filter((x) => x.dates.length)
    if (!due.length) return
    setRaw((s) => {
      const add: SavingsTransaction[] = due.flatMap(({ g, dates }) =>
        dates.map((date) => ({ id: autoInstalmentId(g.id, date), goalId: g.id, type: 'contribution' as const, amount: amountOn(g, date), date, byUserId: g.responsibleUserId, source: 'auto' as const })),
      )
      const ids = new Set(due.map((x) => x.g.id))
      return {
        ...s,
        savingsTransactions: [...s.savingsTransactions.filter((t) => !add.some((a) => a.id === t.id)), ...add],
        savingsGoals: s.savingsGoals.map((g) => (ids.has(g.id) ? { ...g, recordedThrough: today } : g)),
      }
    })
  }, [raw, synced, today, profileId, setRaw])

  const resolveReminder = useCallback((id: string, resolution: ReminderResolution | null) => {
    setRaw((s) => {
      const next = { ...s.reminderResolutions }
      if (resolution) next[id] = resolution
      else delete next[id]
      return { ...s, reminderResolutions: next }
    })
  }, [setRaw])

  const addCustomReminder = useCallback((r: Omit<CustomReminder, 'id' | 'ownerUserId'>) => {
    setRaw((s) => ({
      ...s,
      customReminders: [...s.customReminders, { ...r, id: newId('c'), ownerUserId: s.currentUserId }],
    }))
  }, [setRaw])

  // Household settings are the admin's (the server ignores anyone else's changes to them).
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    if (!isAdmin) return
    setRaw((s) => ({ ...s, settings: { ...s.settings, ...patch } }))
  }, [setRaw, isAdmin])

  const changeMyPin = useCallback(
    async (currentPin: string, pin: string) => {
      if (remote) return changePinRemote(profileId, currentPin, pin)
      // Demo sign-in: the PIN's hash is part of this browser's copy of the data.
      const me = rawRef.current?.users.find((u) => u.id === profileId)
      if (!me?.pinHash || (await hashPin(accountId, profileId, currentPin)) !== me.pinHash) throw new PinError('wrong-pin', 'Your current PIN is incorrect.')
      const pinHash = await hashPin(accountId, profileId, pin)
      setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === profileId ? { ...u, pinHash, hasPin: true } : u)) }))
    },
    [remote, profileId, accountId, setRaw],
  )

  // Dashboard focus is a personal preference, so it stays on this device, per profile.
  const scopeKey = `life-maintenance:scope:${accountId}:${profileId}`
  const [dashboardScope, setScopeState] = useState<DashboardScope>(() => (localStorage.getItem(scopeKey) as DashboardScope | null) ?? 'all')
  const setDashboardScope = useCallback(
    (scope: DashboardScope) => {
      localStorage.setItem(scopeKey, scope)
      setScopeState(scope)
    },
    [scopeKey],
  )

  const renameHousehold = useCallback((name: string) => {
    if (!isAdmin) return
    setRaw((s) => (s.household ? { ...s, household: { ...s.household, name } } : s))
  }, [setRaw, isAdmin])

  const patchOwnership = useCallback((kind: ResponsibleKind, id: Id, patch: Partial<Ownership>) => {
    setRaw((s) => {
      // Private items stay with their owner.
      const fix = <T extends Ownership & { id: Id }>(list: T[]) => list.map((r) => (r.id === id && !r.isPrivate ? { ...r, ...patch } : r))
      switch (kind) {
        case 'bills':
          return { ...s, bills: fix(s.bills) }
        case 'subscriptions':
          return { ...s, subscriptions: fix(s.subscriptions) }
        case 'vehicles':
          return { ...s, vehicles: fix(s.vehicles) }
        case 'savingsGoals':
          return { ...s, savingsGoals: fix(s.savingsGoals) }
      }
    })
  }, [setRaw])

  const setResponsible = useCallback((kind: ResponsibleKind, id: Id, userId: Id) => patchOwnership(kind, id, { responsibleUserId: userId }), [patchOwnership])
  const setOwner = useCallback((kind: ResponsibleKind, id: Id, userId: Id) => patchOwnership(kind, id, { ownerUserId: userId }), [patchOwnership])

  const deleteBill = useCallback((id: Id) => {
    deleteReceiptsOf((p) => !(p.itemKind === 'bill' && p.itemId === id))
    setRaw((s) => ({
      ...s,
      bills: s.bills.filter((b) => b.id !== id),
      occurrences: s.occurrences.filter((o) => o.billId !== id),
      payments: s.payments.filter((p) => !(p.itemKind === 'bill' && p.itemId === id)),
    }))
  }, [setRaw, deleteReceiptsOf])

  const deleteSavingsGoal = useCallback((id: Id) => {
    setRaw((s) => ({
      ...s,
      savingsGoals: s.savingsGoals.filter((g) => g.id !== id),
      savingsTransactions: s.savingsTransactions.filter((t) => t.goalId !== id),
    }))
  }, [setRaw])

  const deleteVehicle = useCallback((id: Id) => {
    setRaw((s) => ({
      ...s,
      vehicles: s.vehicles.filter((v) => v.id !== id),
      fuelLogs: s.fuelLogs.filter((f) => f.vehicleId !== id),
      maintenance: s.maintenance.filter((m) => m.vehicleId !== id),
      vehicleDocuments: s.vehicleDocuments.filter((d) => d.vehicleId !== id),
    }))
  }, [setRaw])

  const deleteFuelLog = useCallback((id: Id) => setRaw((s) => ({ ...s, fuelLogs: s.fuelLogs.filter((f) => f.id !== id) })), [setRaw])
  const deleteMaintenance = useCallback((id: Id) => setRaw((s) => ({ ...s, maintenance: s.maintenance.filter((m) => m.id !== id) })), [setRaw])
  const deleteVehicleDocument = useCallback((id: Id) => setRaw((s) => ({ ...s, vehicleDocuments: s.vehicleDocuments.filter((d) => d.id !== id) })), [setRaw])
  const deleteCustomReminder = useCallback((id: Id) => setRaw((s) => ({ ...s, customReminders: s.customReminders.filter((c) => c.id !== id) })), [setRaw])

  const removeMember = useCallback((userId: Id) => {
    if (!isAdmin) return
    setRaw((s) => {
      if (!s.household || userId === s.currentUserId) return s
      // Their records stay in the household and pass to the household owner.
      const heir = s.household.members.find((m) => m.role === 'owner' && m.userId !== userId)?.userId ?? s.currentUserId
      const fix = <T extends Ownership>(r: T): T => ({
        ...r,
        ownerUserId: r.ownerUserId === userId ? heir : r.ownerUserId,
        responsibleUserId: r.responsibleUserId === userId ? heir : r.responsibleUserId,
      })
      return {
        ...s,
        users: s.users.filter((u) => u.id !== userId),
        household: { ...s.household, members: s.household.members.filter((m) => m.userId !== userId) },
        bills: s.bills.map(fix),
        subscriptions: s.subscriptions.map(fix),
        vehicles: s.vehicles.map(fix),
        savingsGoals: s.savingsGoals.map(fix),
      }
    })
  }, [setRaw, isAdmin])

  const updateProfile = useCallback((input: { profile: Partial<Pick<User, 'relationship' | 'email' | 'upiId'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }) => {
    setRaw((s) => ({
      ...s,
      users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, ...input.profile } : u)),
      settings:
        !isAdmin || input.currency === s.settings.currency
          ? s.settings
          : { ...s.settings, currency: input.currency, timezone: timezoneForCurrency(input.currency) },
    }))
  }, [setRaw, isAdmin])

  const updateReminderPrefs = useCallback((patch: Partial<Pick<User, 'reminderTime' | 'hideNotificationAmounts' | 'emailDigest'>>) => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, ...patch } : u)) }))
  }, [setRaw])

  const setAppearance = useCallback((appearance: ProfileAppearance) => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, appearance } : u)) }))
  }, [setRaw])

  const markTourSeen = useCallback(() => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId && !u.tourSeenAt ? { ...u, tourSeenAt: stamp() } : u)) }))
  }, [setRaw])

  const setPaymentReceipt = useCallback((paymentId: Id, receipt: ReceiptFile | null) => {
    setRaw((s) => ({ ...s, payments: s.payments.map((p) => (p.id === paymentId ? { ...p, receipt: receipt ?? undefined } : p)) }))
  }, [setRaw])

  // ---- UPI payments

  const importUpiTransactions = useCallback((fileName: string, rows: UpiImportRow[]) => {
    if (!rows.length) return 0
    const batchId = newId('ub')
    setRaw((s) => {
      const now = stamp()
      const txs: UpiTransaction[] = []
      const entries: SettleEntry[] = []
      const links: [UpiTransaction, SavingsLink][] = []
      for (const { forUserId, savingsLink, ...r } of rows) {
        const tx: UpiTransaction = { ...r, id: newId('ut'), importBatchId: batchId, createdAt: now }
        txs.push(tx)
        if (forUserId && forUserId !== tx.paidByUserId && canSetUpiFor(tx)) entries.push(upiSettleEntry(tx, forUserId, s.currentUserId, now))
        if (savingsLink && tx.direction === 'debit' && !tx.linkedPaymentId) links.push([tx, savingsLink])
      }
      const next: AppData = {
        ...s,
        upiImports: [...s.upiImports, { id: batchId, fileName, importedAt: now, importedByUserId: s.currentUserId, rowCount: rows.length }],
        upiTransactions: [...s.upiTransactions, ...txs],
        settleEntries: entries.length ? [...s.settleEntries, ...entries] : s.settleEntries,
        bills: learnPayees(s, txs.flatMap((tx) => (tx.linkedPaymentId ? [{ paymentId: tx.linkedPaymentId, tx }] : []))),
      }
      // SIP payments that went into a goal: linked to the instalment, or recorded as one.
      return links.reduce((acc, [tx, link]) => withSavingsLink(acc, tx, link), next)
    })
    return rows.length
  }, [setRaw])

  const addUpiTransaction = useCallback((input: UpiTransactionInput) => {
    setRaw((s) => ({ ...s, upiTransactions: [...s.upiTransactions, { ...input, id: newId('ut'), createdAt: stamp() }] }))
  }, [setRaw])

  const updateUpiTransactions = useCallback((ids: Id[], { subcategoryId, ...patch }: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string; isPrivate?: boolean; subcategoryId?: string | null }) => {
    const set = new Set(ids)
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.map((t) => {
        if (!set.has(t.id)) return t
        const next = { ...t, ...patch }
        if (subcategoryId !== undefined) next.subcategoryId = subcategoryId ?? undefined
        // A new category drops a subcategory from another one.
        else if (patch.category && patch.category !== t.category && t.subcategoryId) next.subcategoryId = undefined
        if (patch.isPrivate !== undefined && t.paidByUserId !== s.currentUserId) next.isPrivate = t.isPrivate
        if (patch.category && patch.category !== t.category) {
          next.categorySource = 'manual'
          next.categoryReason = undefined
        }
        return next
      }),
    }))
  }, [setRaw])

  const setUpiAmount = useCallback((id: Id, amount: number) => {
    const value = Math.round(amount * 100) / 100
    if (!(value > 0)) return
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.map((t) => (t.id === id ? { ...t, amount: value } : t)),
      settleEntries: s.settleEntries.map((e) => (e.upiTransactionId === id ? { ...e, amount: value } : e)),
      savingsTransactions: s.savingsTransactions.map((e) => (e.upiTransactionId === id ? { ...e, amount: value } : e)),
    }))
  }, [setRaw])

  const deleteUpiTransactions = useCallback((ids: Id[]) => {
    const set = new Set(ids)
    // A Settle up entry made from a deleted UPI payment goes with it.
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.filter((t) => !set.has(t.id)),
      settleEntries: s.settleEntries.filter((e) => !e.upiTransactionId || !set.has(e.upiTransactionId)),
      // A savings instalment paid with it stays recorded, just no longer linked.
      savingsTransactions: s.savingsTransactions.some((e) => e.upiTransactionId && set.has(e.upiTransactionId))
        ? s.savingsTransactions.map((e) => (e.upiTransactionId && set.has(e.upiTransactionId) ? { ...e, upiTransactionId: undefined } : e))
        : s.savingsTransactions,
    }))
  }, [setRaw])

  const setUpiFor = useCallback((ids: Id[], forUserId: Id) => {
    const current = rawRef.current
    if (!current) return 0
    const preview = applyUpiFor(current, ids, forUserId, stamp())
    if (!preview.changed) return 0
    if (remote) for (const e of preview.removed) if (e.receipt) void deleteReceipt(e.receipt).catch(() => undefined)
    const now = stamp()
    setRaw((s) => ({ ...s, settleEntries: applyUpiFor(s, ids, forUserId, now).entries }))
    return preview.changed
  }, [setRaw, remote])

  const recordUpiRepayment = useCallback((txId: Id, fromUserId: Id) => {
    setRaw((s) => {
      const t = s.upiTransactions.find((x) => x.id === txId)
      if (!t || t.direction !== 'credit' || fromUserId === t.paidByUserId || s.settleEntries.some((e) => e.upiTransactionId === txId)) return s
      const entry: SettleEntry = {
        id: newId('se'),
        kind: 'settlement',
        amount: t.amount,
        date: t.date,
        paidByUserId: fromUserId,
        forUserId: t.paidByUserId,
        method: 'upi',
        note: t.upiReference ? `UPI ref ${t.upiReference}` : undefined,
        createdByUserId: s.currentUserId,
        createdAt: stamp(),
        upiTransactionId: t.id,
      }
      return { ...s, settleEntries: [...s.settleEntries, entry] }
    })
  }, [setRaw])

  const linkUpiPayment = useCallback((txId: Id, target: { kind: 'bill'; occurrenceId: Id } | { kind: 'subscription'; subscriptionId: Id }) => {
    setRaw((s) => {
      const tx = s.upiTransactions.find((t) => t.id === txId)
      if (!tx || tx.linkedPaymentId) return s
      const base = {
        id: newId('p'),
        amount: tx.amount,
        paidOn: tx.date,
        method: 'upi' as const,
        paidByUserId: tx.paidByUserId,
        note: tx.upiReference ? `UPI ref ${tx.upiReference}` : `UPI · ${tx.merchantRaw}`.slice(0, 200),
        recordedAt: stamp(),
      }
      let payment: Payment
      let subscriptions = s.subscriptions
      if (target.kind === 'bill') {
        const occ = s.occurrences.find((o) => o.id === target.occurrenceId)
        if (!occ) return s
        // Settle up: paying a bill someone else is responsible for means they owe the payer.
        payment = { ...base, itemKind: 'bill', itemId: occ.billId, occurrenceId: occ.id, onBehalfOfUserId: owerFor(s.bills.find((b) => b.id === occ.billId), tx.paidByUserId) }
      } else {
        const sub = s.subscriptions.find((x) => x.id === target.subscriptionId)
        if (!sub) return s
        payment = { ...base, itemKind: 'subscription', itemId: sub.id, onBehalfOfUserId: owerFor(sub, tx.paidByUserId) }
        subscriptions = s.subscriptions.map((x) =>
          x.id === sub.id ? renewed(x) : x,
        )
      }
      const payments = [...s.payments, payment]
      return {
        ...s,
        subscriptions,
        payments,
        bills: learnPayees({ ...s, payments }, [{ paymentId: payment.id, tx }]),
        // The money already counts as a bill/subscription payment, so it's sorted under Bills and confirmed.
        upiTransactions: s.upiTransactions.map((t) =>
          t.id === txId
            ? { ...t, linkedPaymentId: payment.id, category: t.category === 'uncategorized' ? 'bills' : t.category, categorySource: t.category === 'uncategorized' ? 'manual' : t.categorySource, reviewStatus: t.reviewStatus === 'needs-review' ? 'confirmed' : t.reviewStatus }
            : t,
        ),
      }
    })
  }, [setRaw])

  const linkUpiToSavings = useCallback((txId: Id, link: SavingsLink) => {
    setRaw((s) => {
      const tx = s.upiTransactions.find((t) => t.id === txId)
      return tx && tx.direction === 'debit' && !tx.linkedPaymentId ? withSavingsLink(s, tx, link) : s
    })
  }, [setRaw])

  const unlinkUpiFromSavings = useCallback((txId: Id) => {
    setRaw((s) => ({ ...s, savingsTransactions: s.savingsTransactions.map((e) => (e.upiTransactionId === txId ? { ...e, upiTransactionId: undefined } : e)) }))
  }, [setRaw])

  const linkUpiToPayment = useCallback((txId: Id, paymentId: Id) => {
    setRaw((s) => {
      const tx = s.upiTransactions.find((t) => t.id === txId)
      if (!tx || !s.payments.some((p) => p.id === paymentId) || s.upiTransactions.some((t) => t.linkedPaymentId === paymentId)) return s
      return {
        ...s,
        bills: learnPayees(s, [{ paymentId, tx }]),
        upiTransactions: s.upiTransactions.map((t) =>
          t.id === txId && !t.linkedPaymentId
            ? { ...t, linkedPaymentId: paymentId, category: t.category === 'uncategorized' ? 'bills' : t.category, categorySource: t.category === 'uncategorized' ? 'manual' : t.categorySource }
            : t,
        ),
      }
    })
  }, [setRaw])

  const dismissUpiMatches = useCallback((ids: Id[]) => {
    const set = new Set(ids)
    setRaw((s) => ({ ...s, upiTransactions: s.upiTransactions.map((t) => (set.has(t.id) ? { ...t, matchDismissed: true } : t)) }))
  }, [setRaw])

  const saveBudgets = useCallback((entries: { category?: UpiCategory; monthlyLimit: number }[]) => {
    setRaw((s) => {
      let budgets = [...s.budgets]
      for (const e of entries) {
        const existing = budgets.find((b) => (b.category ?? null) === (e.category ?? null))
        if (e.monthlyLimit <= 0) budgets = budgets.filter((b) => b !== existing)
        else if (existing) {
          if (existing.monthlyLimit !== e.monthlyLimit) budgets = budgets.map((b) => (b === existing ? { ...b, monthlyLimit: e.monthlyLimit, updatedAt: stamp() } : b))
        } else budgets.push({ id: newId('bg'), category: e.category, monthlyLimit: e.monthlyLimit, createdByUserId: s.currentUserId, updatedAt: stamp() })
      }
      return { ...s, budgets }
    })
  }, [setRaw])

  const savePlan = useCallback((lines: Partial<Record<PlanCategory, { amount: number; every?: number }>>, forMonth?: string) => {
    setRaw((s) => {
      const current = monthOf(today)
      const month = forMonth && forMonth < current ? forMonth : current
      // A past month keeps the salaries it already remembered; this month notes today's.
      const remembered = month < current ? s.monthPlans.find((p) => p.id === month)?.salaries : undefined
      const plan: MonthPlan = {
        id: month,
        amounts: Object.entries(lines)
          .filter(([, l]) => (l?.amount ?? 0) > 0)
          .map(([category, l]) => {
            const every = everyOf({ every: l!.every })
            // Every 12 months is also saved the way older versions read a yearly line.
            return every === 1 ? { category, amount: l!.amount } : { category, amount: l!.amount, every, ...(every === 12 && { period: 'year' as const }) }
          }),
        salaries: remembered?.length ? remembered : salarySnapshot(s),
        updatedByUserId: s.currentUserId,
        updatedAt: stamp(),
      }
      return { ...s, monthPlans: [...s.monthPlans.filter((p) => p.id !== month), plan] }
    })
  }, [setRaw, today])

  const saveSubcategory = useCallback((input: { id?: string; category: SubGroup; name: string; hidden?: boolean }) => {
    const id = input.id ?? newId('sc')
    setRaw((s) => {
      const saved = s.subcategories.find((x) => x.id === id)
      const next: Subcategory = { id, category: input.category, name: input.name.trim().slice(0, 80), hidden: input.hidden ?? saved?.hidden ?? false, createdByUserId: saved?.createdByUserId ?? s.currentUserId }
      return { ...s, subcategories: [...s.subcategories.filter((x) => x.id !== id), next] }
    })
    return id
  }, [setRaw])

  const deleteSubcategory = useCallback((id: string) => {
    setRaw((s) => {
      const sub = s.subcategories.find((x) => x.id === id)
      if (!sub) return s
      // A spend added by hand carries its plan category as the id when it has no subcategory: keep it where it was.
      const keep = sub.category in planToUpi ? sub.category : undefined
      return {
        ...s,
        subcategories: s.subcategories.filter((x) => x.id !== id),
        upiTransactions: s.upiTransactions.map((t) => (t.subcategoryId === id ? { ...t, subcategoryId: keep } : t)),
      }
    })
  }, [setRaw])

  const setSalary = useCallback((userId: Id, amount: number | undefined) => {
    setRaw((s) => {
      const me = s.users.find((u) => u.id === s.currentUserId)
      if (userId !== s.currentUserId && (!me || roleOf(me, s) !== 'admin')) return s
      return { ...s, users: s.users.map((u) => (u.id === userId ? { ...u, salary: amount === undefined ? undefined : Math.max(0, Math.round(amount)) } : u)) }
    })
  }, [setRaw])

  const saveDocument = useCallback(
    (input: DocumentInput, id?: Id) => {
      const docId = id ?? newId('doc')
      // A replaced file is removed from storage (outside the state update, which may run twice).
      const before = rawRef.current?.documents.find((d) => d.id === docId)?.file
      if (remote && before && before.path !== input.file?.path) void deleteReceipt(before).catch(() => undefined)
      setRaw((s) => {
        const existing = s.documents.find((d) => d.id === docId)
        let doc: HouseholdDocument = existing ? { ...existing, ...input } : { ...input, id: docId, createdOn: today }
        // Only the owner can make a document private (and then it's theirs alone).
        if (doc.isPrivate && existing && !existing.isPrivate && existing.ownerUserId !== s.currentUserId) doc = { ...doc, isPrivate: false }
        else if (doc.isPrivate) doc = { ...doc, ownerUserId: s.currentUserId }
        return { ...s, documents: existing ? s.documents.map((d) => (d.id === docId ? doc : d)) : [...s.documents, doc] }
      })
      return docId
    },
    [setRaw, today, remote],
  )

  const deleteDocument = useCallback((id: Id) => {
    const file = rawRef.current?.documents.find((d) => d.id === id)?.file
    if (remote && file) void deleteReceipt(file).catch(() => undefined)
    setRaw((s) => ({ ...s, documents: s.documents.filter((d) => d.id !== id) }))
  }, [setRaw, remote])

  // ---- Income

  const saveIncome = useCallback(
    (input: IncomeInput, id?: Id) => {
      const incomeId = id ?? newId('inc')
      setRaw((s) => {
        const existing = s.incomes.find((i) => i.id === incomeId)
        let income: Income = existing ? { ...existing, ...input } : { ...input, id: incomeId, ownerUserId: s.currentUserId, createdOn: today }
        // Only the owner can make an entry private (and then it's theirs alone).
        if (income.isPrivate && existing && !existing.isPrivate && existing.ownerUserId !== s.currentUserId) income = { ...income, isPrivate: false }
        return { ...s, incomes: existing ? s.incomes.map((i) => (i.id === incomeId ? income : i)) : [...s.incomes, income] }
      })
      return incomeId
    },
    [setRaw, today],
  )

  const deleteIncome = useCallback((id: Id) => setRaw((s) => ({ ...s, incomes: s.incomes.filter((i) => i.id !== id) })), [setRaw])

  // ---- Settle up

  const saveSettleEntry = useCallback(
    (input: SettleEntryInput, id?: Id) => {
      const entryId = id ?? newId('se')
      setRaw((s) => {
        const existing = s.settleEntries.find((e) => e.id === entryId)
        // Editing answers a query: the line counts again with the corrected details.
        const entry: SettleEntry = existing
          ? { ...existing, ...input, query: undefined }
          : { ...input, id: entryId, createdByUserId: s.currentUserId, createdAt: stamp() }
        return { ...s, settleEntries: existing ? s.settleEntries.map((e) => (e.id === entryId ? entry : e)) : [...s.settleEntries, entry] }
      })
      return entryId
    },
    [setRaw],
  )

  const deleteSettleEntry = useCallback((id: Id) => {
    const file = rawRef.current?.settleEntries.find((e) => e.id === id)?.receipt
    if (remote && file) void deleteReceipt(file).catch(() => undefined)
    setRaw((s) => ({ ...s, settleEntries: s.settleEntries.filter((e) => e.id !== id) }))
  }, [setRaw, remote])

  const setOwingQuery = useCallback(
    (key: OwingKey, reason: string | null) => {
      const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
      setRaw((s) => {
        const query = reason === null ? undefined : { byUserId: s.currentUserId, reason, at: stamp() }
        if (kind === 'se') return { ...s, settleEntries: s.settleEntries.map((e) => (e.id === id ? { ...e, query } : e)) }
        return { ...s, payments: s.payments.map((p) => (p.id === id ? { ...p, owingQuery: query } : p)) }
      })
    },
    [setRaw],
  )
  const queryOwing = useCallback((key: OwingKey, reason: string) => setOwingQuery(key, reason), [setOwingQuery])
  const clearOwingQuery = useCallback((key: OwingKey) => setOwingQuery(key, null), [setOwingQuery])

  const setPaymentOnBehalf = useCallback((paymentId: Id, userId: Id | undefined) => {
    setRaw((s) => ({
      ...s,
      payments: s.payments.map((p) =>
        p.id === paymentId ? { ...p, onBehalfOfUserId: userId && userId !== p.paidByUserId ? userId : undefined, owingQuery: undefined } : p,
      ),
    }))
  }, [setRaw])

  const rememberMerchant = useCallback((merchantKey: string, category: UpiCategory) => {
    setRaw((s) => {
      const now = stamp()
      const existing = s.merchantMappings.find((m) => m.merchantKey === merchantKey)
      const merchantMappings = existing
        ? s.merchantMappings.map((m) => (m.id === existing.id ? { ...m, category, isActive: true, updatedAt: now } : m))
        : [...s.merchantMappings, { id: newId('mm'), merchantKey, category, isActive: true, createdByUserId: s.currentUserId, createdAt: now, updatedAt: now }]
      // The user just stated what this merchant is: settle its rows that were still waiting.
      const upiTransactions = s.upiTransactions.map((t) =>
        t.merchantNormalised === merchantKey && t.reviewStatus === 'needs-review' && t.direction === 'debit'
          ? { ...t, category, categorySource: 'user-mapping' as const, categoryReason: `Your rule for "${merchantKey}"`, reviewStatus: 'confirmed' as const }
          : t,
      )
      return { ...s, merchantMappings, upiTransactions }
    })
  }, [setRaw])

  const updateMerchantMapping = useCallback((id: Id, patch: Partial<Pick<MerchantMapping, 'category' | 'isActive'>>) => {
    setRaw((s) => ({ ...s, merchantMappings: s.merchantMappings.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: stamp() } : m)) }))
  }, [setRaw])

  const deleteMerchantMapping = useCallback((id: Id) => {
    setRaw((s) => ({ ...s, merchantMappings: s.merchantMappings.filter((m) => m.id !== id) }))
  }, [setRaw])

  const resetDemo = useCallback(
    () =>
      setRaw((s) =>
        // The reviewer login keeps User A / User B and their PINs.
        reviewer ? reviewerData(today, Object.fromEntries(s.users.flatMap((u) => (u.pinHash ? [[u.id, u.pinHash]] : [])))) : seed === 'demo' ? createMockData(today) : createEmptyData(email),
      ),
    [setRaw, today, seed, email, reviewer],
  )

  // The running month remembers everyone's salary (once a plan or a salary exists), so a later raise doesn't
  // rewrite what an earlier month saved.
  const snapshotDue = !!raw && raw.account.configured && needsSalarySnapshot(raw, monthOf(today))
  useEffect(() => {
    if (!snapshotDue) return
    setRaw((s) => {
      const month = monthOf(today)
      if (!needsSalarySnapshot(s, month)) return s
      const base = s.monthPlans.find((p) => p.id === month) ?? planFor(s, month)
      const plan: MonthPlan = { id: month, amounts: base?.amounts ?? [], salaries: salarySnapshot(s), updatedByUserId: base?.updatedByUserId ?? s.currentUserId, updatedAt: stamp() }
      return { ...s, monthPlans: [...s.monthPlans.filter((p) => p.id !== month), plan] }
    })
  }, [snapshotDue, setRaw, today])

  // What this profile may see. (Real logins only receive that much from the server anyway.)
  const visible = useMemo(() => (raw ? visibleTo(raw, profileId) : null), [raw, profileId])

  // The opened profile was removed (by the admin, on another device, or by resetting the demo).
  const missing = !!raw && raw.account.configured && !raw.users.some((u) => u.id === profileId)
  useEffect(() => {
    if (missing) lock()
  }, [missing, lock])

  if (!raw || !visible || missing) return <LoadingData error={loadError} onRetry={() => void syncNow()} />
  const data = visible

  const value: Store = {
    today,
    sync: { ...syncState, retry: () => void syncNow() },
    raw: data,
    data,
    isAdmin,
    switchProfile: lock,
    dashboardScope,
    setDashboardScope,
    changeMyPin,
    saveBill,
    setBillStatus,
    recordPayment,
    removePayments,
    updateOccurrence,
    saveSubscription,
    setSubscriptionStatus,
    deleteSubscription,
    markRenewed,
    setPaymentReceipt,
    importUpiTransactions,
    addUpiTransaction,
    updateUpiTransactions,
    setUpiAmount,
    deleteUpiTransactions,
    linkUpiPayment,
    dismissUpiMatches,
    linkUpiToPayment,
    linkUpiToSavings,
    unlinkUpiFromSavings,
    saveBudgets,
    savePlan,
    saveSubcategory,
    deleteSubcategory,
    setSalary,
    saveDocument,
    deleteDocument,
    saveIncome,
    deleteIncome,
    saveSettleEntry,
    deleteSettleEntry,
    queryOwing,
    clearOwingQuery,
    setPaymentOnBehalf,
    setUpiFor,
    recordUpiRepayment,
    rememberMerchant,
    updateMerchantMapping,
    deleteMerchantMapping,
    addSavingsTransaction,
    deleteSavingsTransaction,
    spreadOpening,
    saveSavingsGoal,
    updateSipValue,
    saveVehicle,
    addFuelLog,
    addMaintenance,
    saveVehicleDocument,
    setGoalStatus,
    resolveReminder,
    addCustomReminder,
    updateSettings,
    updateProfile,
    setAppearance,
    updateReminderPrefs,
    markTourSeen,
    renameHousehold,
    setResponsible,
    setOwner,
    deleteBill,
    deleteSavingsGoal,
    deleteVehicle,
    deleteFuelLog,
    deleteMaintenance,
    deleteVehicleDocument,
    deleteCustomReminder,
    removeMember,
    resetDemo,
  }
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

/** First load on a device that has no copy of the data yet. */
function LoadingData({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
      {error ? (
        <>
          <p className="font-medium text-slate-800">Couldn't load your data</p>
          <p className="max-w-sm text-sm text-slate-500">{error}</p>
          <button type="button" onClick={onRetry} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white">
            Try again
          </button>
        </>
      ) : (
        <>
          <span className="size-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
          <p className="text-sm text-slate-500">Loading your data…</p>
        </>
      )}
    </div>
  )
}

export function useStore(): Store {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <AppStoreProvider>')
  return ctx
}

export function useUser(id: Id | undefined) {
  const { raw } = useStore()
  return raw.users.find((u) => u.id === id)
}

export function useCurrentUser() {
  const { raw } = useStore()
  return raw.users.find((u) => u.id === raw.currentUserId)!
}
