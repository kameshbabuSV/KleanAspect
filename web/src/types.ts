// Domain types for the KleanAspect UI.
// These mirror the conceptual data model in the product plan (section 12) so the
// mock store can later be replaced by calls to the ASP.NET Core API.
// Dates are ISO calendar dates ("YYYY-MM-DD"); amounts are rupees.

export type Id = string
export type ISODate = string

/**
 * A profile. One login account (email) can hold several profiles, e.g. you and
 * your partner; only the account owner signs in, members are profiles inside it.
 */
/** Light/dark, text size and colour theme. Spelled as in lib/appearance.ts. */
export interface ProfileAppearance {
  theme: 'light' | 'dark' | 'system'
  textSize: 'normal' | 'large'
  palette: 'ocean' | 'forest' | 'sunset' | 'grape' | 'blossom' | 'cloud' | 'mint' | 'lavender' | 'sand'
}

export interface User {
  id: Id
  name: string
  email: string
  color: string // avatar color class
  /** Emoji avatar; falls back to initials on `color` when absent. */
  avatar?: string
  /** Monthly take-home salary in the account currency. */
  salary?: number
  /** The day of the month the salary comes in (1–31). */
  salaryDay?: number
  /** How a member relates to the account owner, e.g. "Spouse". */
  relationship?: string
  /** When this person finished or skipped the product tour (absent: show it on the dashboard). */
  tourSeenAt?: string
  /** The first profile on a login is the admin; everyone added later is a member. */
  role?: ProfileRole
  /** Where other members can pay this person back (Settle up's "Pay via UPI"). */
  upiId?: string
  /** When this person's daily reminders go out, "HH:mm" in the household's time zone (absent: 09:00). */
  reminderTime?: string
  /** Leave amounts out of phone notifications (they show on the lock screen). */
  hideNotificationAmounts?: boolean
  /** This person's reminder email (absent: the household default). */
  emailDigest?: 'off' | 'daily' | 'weekly'
  /** How the app looks for this person, on every device they use (absent: the defaults). */
  appearance?: ProfileAppearance

  /** False for profiles from before PINs (their owner sets one when they next open it). */
  hasPin?: boolean
  /** Made for someone joining from their own phone with an invite; nobody can open it until they do. */
  awaitingInvite?: boolean
  /** Demo sign-in only: the PIN's hash, kept in this browser. Real logins keep PINs on the server. */
  pinHash?: string
  /** Demo sign-in only: when the PIN was last replaced with "Forgot PIN". */
  pinChangedAt?: string
}

export type ProfileRole = 'admin' | 'member'

/** Records their owner can hide from everyone else on the login (the admin included). */
export interface Privacy {
  /** Only the owner (for UPI payments: whoever paid) sees it. */
  isPrivate?: boolean
}

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD' | 'AUD' | 'CAD' | 'JPY'

/** The login account. Set up once, on first sign-in, by the Configure flow. */
export interface Account {
  email: string
  configured: boolean
  configuredOn?: ISODate
}

export type MemberRole = 'owner' | 'member'
/** Members are profiles on the login, so they're active as soon as they're added. */
export type MemberStatus = 'active'

export interface HouseholdMember {
  userId: Id
  role: MemberRole
  status: MemberStatus
  joinedOn?: ISODate
}

export type ContributionModel = 'assigned' | 'equal' | 'percentage' | 'fixed'

export interface Household {
  id: Id
  name: string
  members: HouseholdMember[]
  contributionModel: ContributionModel
}

/**
 * Ownership vs responsibility. Everything on a login belongs to the household
 * and is visible to every profile on it; there are no private records.
 * Owner = whose item it is; Responsible = who pays / handles it.
 */
export interface Ownership extends Privacy {
  createdByUserId: Id
  ownerUserId: Id
  responsibleUserId: Id
}

export type Frequency = 'one-time' | 'weekly' | 'monthly' | 'bi-monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'custom'

export interface Recurrence {
  frequency: Frequency
  /** First due date; for monthly-style rules, its day-of-month is the anchor. */
  startDate: ISODate
  /** Only for frequency "custom": repeat every N days. */
  intervalDays?: number
  endDate?: ISODate
}

export type BillCategory =
  | 'housing'
  | 'utilities'
  | 'mobile'
  | 'internet'
  | 'loan'
  | 'credit-card'
  | 'insurance'
  | 'education'
  | 'other'

export type PaymentMethod = 'upi' | 'bank-transfer' | 'card' | 'cash' | 'auto-debit' | 'other'
export type Priority = 'low' | 'normal' | 'high'
export type BillStatus = 'active' | 'paused' | 'archived'

export interface Bill extends Ownership {
  id: Id
  name: string
  /** The older bill category, kept for the server and earlier versions; derived from subcategoryId when set. */
  category: BillCategory
  /** Its Monthly budget category or subcategory ("family", "utilities.electricity"). Missing: from `category`. */
  subcategoryId?: string
  amountType: 'fixed' | 'variable'
  /** Fixed amount, or the expected amount for variable bills. */
  amount: number
  recurrence: Recurrence
  paymentMethod?: PaymentMethod
  reminderDaysBefore: number[]
  priority: Priority
  /** "HH:mm": this bill's own notification time. Missing: the household's reminder time (Settings). */
  reminderTime?: string
  notes?: string
  status: BillStatus
  createdOn: ISODate
  /** Optional: the payee's UPI ID. When set, "Pay" can open a UPI app with the amount filled in. */
  payeeUpiId?: string
  /** The dependent this bill is for (a child, a parent…). Absent: the household's own. */
  forDependentId?: Id
  /** Loan / EMI bills: what was borrowed, so the app can show what's left. */
  loan?: LoanDetails
  /** Credit card bills. */
  card?: CardDetails
}

export interface LoanDetails {
  principal: number
  /** Yearly interest rate in percent, e.g. 8.5. */
  annualRate: number
  tenureMonths: number
  /** EMIs already paid before the bill was added to the app. */
  paidBefore: number
  lender?: string
}

export interface CardDetails {
  last4?: string
  creditLimit?: number
  issuer?: string
  /** The card's spends are added one by one, so paying its bill isn't counted as spending again. */
  spendsTracked?: boolean
}

/** A single billing period of a bill. Exceptions apply to one occurrence only. */
export interface BillOccurrence {
  id: Id
  billId: Id
  dueDate: ISODate
  amountDue: number
  /** True when the amount is the variable bill's estimate rather than the actual bill. */
  estimated: boolean
  /** True when the amount or due date was changed for this occurrence only. */
  isException: boolean
  /** Credit card statements: the minimum amount due (the statement total is amountDue). */
  minimumDue?: number
}

export type BillingCycle = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly'
export type SubscriptionStatus = 'active' | 'paused' | 'cancelled'
export type SubscriptionCategory =
  | 'entertainment'
  | 'music'
  | 'shopping'
  | 'cloud'
  | 'software'
  | 'fitness'
  | 'news'
  | 'other'

export interface PricePoint {
  effectiveOn: ISODate
  price: number
}

export interface Subscription extends Ownership {
  /** Its own notification time, "HH:mm" (absent: the household's reminder time). */
  reminderTime?: string
  id: Id
  name: string
  category: SubscriptionCategory
  price: number
  billingCycle: BillingCycle
  nextRenewalDate: ISODate
  paymentMethod?: PaymentMethod
  autoRenew: 'yes' | 'no' | 'unknown'
  status: SubscriptionStatus
  trialEndsOn?: ISODate
  reminderDaysBefore: number[]
  priceHistory: PricePoint[]
  /** The dependent this subscription is for (a child's learning app). Absent: the household's own. */
  forDependentId?: Id
  notes?: string
  createdOn: ISODate
}

/** A receipt file in private storage (uploaded through the API). */
export interface ReceiptFile {
  /** Storage path, "{accountId}/{yyyy-MM}/{id}.ext". */
  path: string
  fileName: string
  contentType: string
  size: number
}

/** Append-only payment event. Never edited in place. */
export interface Payment {
  id: Id
  itemKind: 'bill' | 'subscription'
  itemId: Id
  occurrenceId?: Id
  amount: number
  paidOn: ISODate
  method?: PaymentMethod
  paidByUserId: Id
  note?: string
  recordedAt: string
  /** Photo or PDF of the receipt, if one was attached. */
  receipt?: ReceiptFile
  /** Settle up: the member who owes the payer for this payment. Absent: the payer's own payment. */
  onBehalfOfUserId?: Id
  /** Paid from the household's joint account, not from the payer's own money. */
  fromPot?: boolean
  /** Set when the member who owes says it's wrong; it stops counting until cleared. */
  owingQuery?: OwingQuery
}

/** "This isn't right": raised by the member who owes, cleared by fixing or confirming the entry. */
export interface OwingQuery {
  byUserId: Id
  reason: string
  at: string
}

/**
 * One Settle up line. Either way round it means "forUserId owes paidByUserId the amount":
 * an expense (A paid for something B is responsible for) or a settlement (B paid A back).
 */
export interface SettleEntry {
  id: Id
  kind: 'expense' | 'settlement'
  title?: string
  amount: number
  date: ISODate
  paidByUserId: Id
  forUserId: Id
  method?: PaymentMethod
  note?: string
  receipt?: ReceiptFile
  createdByUserId: Id
  createdAt: string
  query?: OwingQuery
  /** The imported UPI payment this entry was made from, if any (so it isn't added twice). */
  upiTransactionId?: Id
}

export type FuelType = 'petrol' | 'diesel' | 'cng' | 'electric' | 'hybrid'

export interface Vehicle extends Ownership {
  id: Id
  name: string
  type: 'car' | 'bike'
  registration: string
  makeModel: string
  /** No longer asked for; kept for vehicles added before. */
  purchaseDate?: ISODate | null
  fuelType: FuelType
  /** Last known reading, if anyone gave one. Fuel and service entries with a higher reading move it on. */
  odometer?: number | null
}

export interface FuelLog {
  id: Id
  vehicleId: Id
  date: ISODate
  /** Optional: most people remember the amount, not the litres. Needed (with the odometer) for mileage. */
  litres?: number | null
  totalCost: number
  odometer?: number | null
  station?: string
  /** Only matters for mileage (fills with litres and an odometer reading). */
  fullTank: boolean
  /** Who paid for the fill. Older entries without it count for the vehicle's responsible person. */
  paidByUserId?: Id
  /** The UPI payment this fill was made from, so it isn't counted twice. */
  upiTransactionId?: Id
}

export type MaintenanceType = 'service' | 'oil' | 'tyres' | 'battery' | 'brakes' | 'filters' | 'repair' | 'other'

export interface MaintenanceRecord {
  id: Id
  vehicleId: Id
  type: MaintenanceType
  title: string
  date: ISODate
  odometer?: number | null
  cost: number
  serviceCentre?: string
  notes?: string
  nextDueDate?: ISODate
  nextDueOdometer?: number
  /** Who paid for the work. Older entries without it count for the vehicle's responsible person. */
  paidByUserId?: Id
}

export type VehicleDocumentType = 'insurance' | 'puc' | 'registration' | 'licence' | 'warranty'

export interface VehicleDocument {
  id: Id
  vehicleId: Id
  type: VehicleDocumentType
  label: string
  expiresOn: ISODate
  reference?: string
}

export type SavingsGoalStatus = 'active' | 'paused' | 'completed'

export type SavingsGoalKind = 'sip' | 'emergency' | 'vehicle' | 'house' | 'vacation' | 'education' | 'gadget' | 'custom'

/** How often a SIP instalment falls due. Daily means every business day (Mon–Fri). */
export type SipFrequency = 'daily' | 'weekly' | 'fortnightly' | 'monthly' | 'quarterly'

export interface SavingsGoal extends Ownership {
  /** Its own notification time, "HH:mm" (absent: the household's reminder time). */
  reminderTime?: string
  id: Id
  name: string
  kind: SavingsGoalKind
  /** 0 means no target (allowed for SIPs). */
  targetAmount: number
  plannedMonthly: number
  /** Day of month the planned contribution is due. */
  contributionDay: number
  targetDate?: ISODate
  status: SavingsGoalStatus
  createdOn: ISODate
  // ---- SIP (systematic investment plan) only. For a SIP, targetAmount may be 0 (no target),
  // plannedMonthly is the instalment (per frequency, not per month) and contributionDay the debit date for monthly SIPs. Status "completed" means stopped.
  autoDebit?: boolean
  folio?: string
  /** Missing means monthly (goals, and SIPs added before frequencies existed). */
  frequency?: SipFrequency
  /** First instalment, which sets the weekday (weekly, fortnightly) or the months (quarterly). Missing means createdOn. */
  startDate?: ISODate
  /** Auto-debit SIPs: instalments up to this date have been recorded automatically (see lib/sip.ts autoInstalments). */
  recordedThrough?: ISODate
  /** Latest market value the user entered; invested amount is the sum of instalments minus redemptions. */
  currentValue?: number
  valueUpdatedOn?: ISODate
}

export interface SavingsTransaction {
  id: Id
  goalId: Id
  type: 'contribution' | 'withdrawal'
  amount: number
  date: ISODate
  byUserId: Id
  note?: string
  /**
   * "auto": recorded by itself for an auto-debit SIP. "top-up": extra money, not the scheduled instalment.
   * "opening": what was already saved before the goal was added, its starting balance (no month's saving).
   * Missing: an instalment entered by hand.
   */
  source?: 'auto' | 'top-up' | 'opening'
}

/** Money coming in besides each person's salary (salaries are set on the profile). */
export type IncomeKind = 'bonus' | 'business' | 'freelance' | 'rental' | 'interest' | 'dividend' | 'refund' | 'gift' | 'other'

/** Money received besides salaries: a bonus, rent from a tenant, interest, freelance work… */
export interface Income extends Privacy {
  id: Id
  source: string
  kind: IncomeKind
  amount: number
  /** When it came in; for a monthly income, the first month it counts. */
  receivedOn: ISODate
  /** Whose money it is. */
  receivedByUserId: Id
  /** Comes every month (rent, a retainer): counts each month from receivedOn until endedOn. */
  repeatsMonthly: boolean
  /** A monthly income that stopped: the last month it counts. */
  endedOn?: ISODate
  notes?: string
  ownerUserId: Id
  createdOn: ISODate
}

export interface CustomReminder extends Privacy {
  /** Its own notification time, "HH:mm" (absent: the household's reminder time). */
  reminderTime?: string
  id: Id
  title: string
  date: ISODate
  notes?: string
  ownerUserId: Id
  /** Repeats from its date (monthly, yearly…). Absent or one-time: once. */
  repeat?: Frequency
  /** The dependent it is about (a vaccination, a fee…). */
  forDependentId?: Id
}

export type ReminderResolution = 'completed' | 'dismissed'

/** Dashboard focus: what I'm responsible for, or everything in the household. */
export type DashboardScope = 'mine' | 'all'

export interface Settings {
  /** Bills at or above this amount are highlighted on the dashboard (the plan's "X"). */
  importantThreshold: number
  importantWindowDays: number
  timelineDays: number
  defaultReminderDays: number[]
  channels: { inApp: boolean; email: boolean }
  emailDigest: 'off' | 'daily' | 'weekly'
  timezone: string
  /** When phones get the household's daily reminders, "HH:mm" in `timezone` (absent: 09:00). */
  reminderTime?: string
  currency: CurrencyCode
  dashboardScope?: DashboardScope
  /** Budget alerts: each morning, phones hear about categories at or past this % of their plan (0: off; absent: 80). */
  budgetAlertPercent?: number
}

// ---- UPI payments (spec: "UPI Expense Tracker — Automatic Categorisation" v1.0) ----

export type UpiCategory =
  | 'food'
  | 'groceries'
  | 'pharmacy'
  | 'fuel'
  | 'shopping'
  | 'bills'
  | 'healthcare'
  | 'entertainment'
  | 'household'
  | 'personal'
  | 'sip'
  | 'transfers'
  | 'uncategorized'

/** Where a transaction's category came from. */
export type CategorySource = 'manual' | 'user-mapping' | 'default-rule' | 'unresolved'
/** Only confirmed (and included) rows count towards totals. */
export type ReviewStatus = 'needs-review' | 'confirmed' | 'excluded'

export interface UpiTransaction extends Privacy {
  id: Id
  /** Date of payment (time kept separately when the statement has it). */
  date: ISODate
  time?: string
  /** Original recipient / statement narration, never altered. */
  merchantRaw: string
  /** Cleaned merchant key used for matching. */
  merchantNormalised: string
  upiReference?: string
  accountLabel?: string
  amount: number
  direction: 'debit' | 'credit'
  category: UpiCategory
  categorySource: CategorySource
  /** Why this category was suggested, e.g. 'Keyword "SWIGGY"'. */
  categoryReason?: string
  reviewStatus: ReviewStatus
  importBatchId?: Id
  sourceType: 'csv' | 'pdf' | 'manual'
  /** The profile whose spending this is (defaults to whoever imported it). */
  paidByUserId: Id
  note?: string
  createdAt: string
  /** The bill or subscription payment this UPI payment was matched to. */
  linkedPaymentId?: Id
  /** The user said it isn't a bill or subscription payment (stop suggesting matches). */
  matchDismissed?: boolean
  /** Finer grouping within its plan category: a built-in id ("groceries.vegetables") or a Subcategory id. */
  subcategoryId?: string
  /** The dependent this spend was for (a child, a parent…). Absent: the household's own. */
  forDependentId?: Id
}

/** A monthly spending limit for one UPI category, or for all spending when category is absent. */
export interface Budget {
  id: Id
  category?: UpiCategory
  monthlyLimit: number
  createdByUserId: Id
  updatedAt: string
}

/**
 * The household's plan for one month (id "2026-12"): an amount per plan category (see lib/plan.ts) and each
 * person's salary as it stood that month. A month without its own plan uses the latest one before it.
 */
export interface MonthPlan {
  id: string
  /** period 'year': a yearly amount (fees, insurance), judged over the last 12 months; otherwise per month. */
  /** `every`: how many months the amount covers (missing: 1). `period: 'year'` is how older versions saved every 12. */
  amounts: { category: string; amount: number; period?: 'year'; every?: number }[]
  salaries: { userId: Id; amount: number }[]
  updatedByUserId: Id
  updatedAt: string
}

/** A subcategory the household added, or a rename / hide of a built-in one (same id as the built-in). */
/** Money put into, or taken out of, the household's joint account by one member. */
export interface PotEntry {
  id: Id
  kind: 'deposit' | 'withdrawal'
  amount: number
  date: ISODate
  userId: Id
  note?: string
  createdByUserId: Id
}

/** Someone the household looks after who doesn't use the app: a child, a parent, a brother at college. */
export interface Dependent {
  id: Id
  name: string
  /** "Son", "Father", "Brother"… */
  relationship?: string
  birthDate?: ISODate
  createdByUserId: Id
}

export interface Subcategory {
  id: Id
  category: string
  name: string
  hidden: boolean
  createdByUserId: Id
}

export type DocumentKind =
  | 'passport'
  | 'aadhaar'
  | 'pan'
  | 'driving-licence'
  | 'voter-id'
  | 'ration-card'
  | 'id-card'
  | 'birth-certificate'
  | 'health-insurance'
  | 'life-insurance'
  | 'home-insurance'
  | 'property-papers'
  | 'warranty'
  | 'lease'
  | 'certificate'
  | 'other'

/** Passport, insurance policy, warranty, lease… with an optional expiry. */
export interface HouseholdDocument extends Privacy {
  /** Its own notification time, "HH:mm" (absent: the household's reminder time). */
  reminderTime?: string
  id: Id
  title: string
  kind: DocumentKind
  number?: string
  /** Whose document it is, if it belongs to one person. */
  holderUserId?: Id
  /** Whose document it is when it belongs to a dependent (a child's birth certificate, a parent's policy). */
  forDependentId?: Id
  issuedOn?: ISODate
  expiresOn?: ISODate
  reminderDaysBefore: number[]
  notes?: string
  file?: ReceiptFile
  ownerUserId: Id
  createdOn: ISODate
}

/** One line of the household's history, written by the server. */
export interface ActivityEntry {
  id: number
  at: string
  profileId: Id
  action: string
  collection: string
  recordId: string
  label: string
  amount?: number
}

/** A remembered merchant → category rule, shared by the household. */
export interface MerchantMapping {
  id: Id
  merchantKey: string
  category: UpiCategory
  /** The budget category when the UPI category can't say it (Family support…); see lib/categories. */
  subcategoryId?: string
  isActive: boolean
  createdByUserId: Id
  createdAt: string
  updatedAt: string
}

export interface UpiImportBatch {
  id: Id
  fileName: string
  importedAt: string
  importedByUserId: Id
  rowCount: number
}

export interface AppData {
  version: number
  account: Account
  currentUserId: Id
  users: User[]
  household: Household | null
  bills: Bill[]
  occurrences: BillOccurrence[]
  subscriptions: Subscription[]
  payments: Payment[]
  vehicles: Vehicle[]
  fuelLogs: FuelLog[]
  maintenance: MaintenanceRecord[]
  vehicleDocuments: VehicleDocument[]
  savingsGoals: SavingsGoal[]
  savingsTransactions: SavingsTransaction[]
  customReminders: CustomReminder[]
  incomes: Income[]
  /** Completed / dismissed state for derived reminders, keyed by reminder id. */
  reminderResolutions: Record<Id, ReminderResolution>
  settings: Settings
  upiTransactions: UpiTransaction[]
  merchantMappings: MerchantMapping[]
  upiImports: UpiImportBatch[]
  budgets: Budget[]
  monthPlans: MonthPlan[]
  subcategories: Subcategory[]
  documents: HouseholdDocument[]
  settleEntries: SettleEntry[]
  dependents: Dependent[]
  potEntries: PotEntry[]
}
