import { amountOn, frequencyOf, monthlyEquivalent, scheduleText, sipFrequencyLabel } from "./sip";
import type { AppData, Id } from "../types";
import { formatDateLong, formatMonth } from "./dates";
import { downloadXlsx, excelFileName, type SheetSpec } from "./xlsx";
import {
  billCategoryLabel,
  documentTypeLabel,
  frequencyLabel,
  maintenanceTypeLabel,
  subscriptionCategoryLabel,
  fuelTypeLabel,
  householdDocumentKindLabel,
  incomeKindLabel,
  paymentMethodLabel,
  savingsKindLabel,
} from "./format";
import { everyLabel, everyOf, notSpendingGroups, planCategories, planCategory, subcategoriesOf, type PlanCategory, type SubGroup } from "./plan";
import { owingLines } from "./settle";
import {
  countsAsSpending,
  reviewStatusLabel,
  spendingPeriods,
  upiCategories,
  upiCategoryLabel,
  weekStartOf,
  type Grouping,
} from "./upi";

export type CsvValue = string | number | boolean | null | undefined;

/**
 * Builds a CSV that opens cleanly in Excel / Google Sheets: UTF-8 BOM (so ₹ and names
 * survive), quoted fields, and text that starts with = + - @ is prefixed with ' so a
 * merchant name can never run as a spreadsheet formula.
 */
export function toCsv(columns: string[], rows: CsvValue[][]): string {
  const cell = (v: CsvValue) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    let s = v;
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    "\uFEFF" + [columns, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")
  );
}

export function downloadFile(
  fileName: string,
  content: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Readable names for each export: the file name and the sheet's tab. */
const exportTitles: Record<string, string> = {
  bills: "Bills",
  payments: "Payments",
  renewals: "Subscription renewals",
  subscriptions: "Subscriptions",
  vehicles: "Vehicles",
  "fuel-log": "Fuel log",
  "vehicle-service": "Service history",
  "vehicle-documents": "Vehicle documents",
  "savings-goals": "Savings goals & SIPs",
  "savings-transactions": "Savings contributions",
  "upi-payments": "UPI payments",
  "merchant-rules": "Merchant rules",
  incomes: "Income",
  documents: "Documents",
  "settle-up": "Settle up",
  reminders: "Reminders",
  "month-plans": "Monthly plans",
  subcategories: "Subcategories",
};

/** Columns worth adding up in a totals row. */
const SUMMED = /^(amount|cost|total cost|price|total spent|spent|paid|planned|saved|income|litres)$/i;

/** While set, exports are gathered into one workbook ("Everything") instead of each downloading. */
let gathering: SheetSpec[] | null = null;
let household = "";

// ---------------------------------------------------------------- one month

/** While set ("2026-11"), lists with dates keep that month's rows; lists without (bills, vehicles…) go out whole. */
let period: string | undefined;

/** The exports that have dates, so a month narrows them. */
const datedSheets = new Set(["payments", "renewals", "upi-payments", "fuel-log", "vehicle-service", "savings-transactions", "incomes", "settle-up", "month-plans", "reminders"]);

/** Runs exports for one month (undefined: all months). */
export function exportingMonth(month: string | undefined, run: () => void) {
  period = month || undefined;
  try {
    run();
  } finally {
    period = undefined;
  }
}

/** The data as the month being exported sees it: its dated rows only. A monthly income counts in every month it runs. */
function forPeriod(data: AppData): AppData {
  const m = period;
  if (!m) return data;
  const end = `${m}-31`;
  const start = `${m}-01`;
  const inM = (d: string | undefined) => !!d && d.startsWith(m);
  return {
    ...data,
    payments: data.payments.filter((p) => inM(p.paidOn)),
    upiTransactions: data.upiTransactions.filter((t) => inM(t.date)),
    fuelLogs: data.fuelLogs.filter((f) => inM(f.date)),
    maintenance: data.maintenance.filter((x) => inM(x.date)),
    savingsTransactions: data.savingsTransactions.filter((t) => inM(t.date)),
    incomes: data.incomes.filter((i) => inM(i.receivedOn) || (i.repeatsMonthly && i.receivedOn <= end && (!i.endedOn || i.endedOn >= start))),
    settleEntries: data.settleEntries.filter((e) => inM(e.date)),
    monthPlans: data.monthPlans.filter((p) => p.id === m),
    customReminders: data.customReminders.filter((r) => inM(r.date)),
  };
}

/** Months there is something dated to export from, newest first, this month included (at most 36). */
export function exportMonths(data: AppData, today: string): string[] {
  const set = new Set<string>([today.slice(0, 7)]);
  const add = (d: string | undefined) => d && d.length >= 7 && d <= today && set.add(d.slice(0, 7));
  for (const p of data.payments) add(p.paidOn);
  for (const t of data.upiTransactions) add(t.date);
  for (const f of data.fuelLogs) add(f.date);
  for (const x of data.maintenance) add(x.date);
  for (const t of data.savingsTransactions) add(t.date);
  for (const i of data.incomes) add(i.receivedOn);
  for (const e of data.settleEntries) add(e.date);
  return [...set].sort().reverse().slice(0, 36);
}

/** One sheet, as its own Excel file (or into the workbook being gathered). */
export function downloadCsv(
  name: string,
  today: string,
  columns: string[],
  rows: CsvValue[][],
) {
  const base = exportTitles[name] ?? name;
  // A month's export says so; a list without dates says it's whole.
  const monthName = period ? formatMonth(`${period}-01`) : "";
  const dated = period && datedSheets.has(name);
  const title = dated ? `${base} · ${monthName}` : base;
  const sheet: SheetSpec = {
    name: base,
    title: household ? `${title} · ${household}` : title,
    notes: [
      `Exported from KleanAspect on ${formatDateLong(today)} · ${rows.length} ${rows.length === 1 ? "row" : "rows"}${dated ? ` in ${monthName}` : ""}`,
      ...(period && !dated ? [`The whole list: it isn't by month (exported with ${monthName})`] : []),
    ],
    columns: columns.map((header) => ({ header, total: SUMMED.test(header) })),
    rows,
  };
  if (gathering) gathering.push(sheet);
  else downloadXlsx(excelFileName(base, dated ? monthName : formatDateLong(today)), [sheet]);
}

/** Runs exports with the household's name in each sheet's title. */
function inHousehold<T>(data: AppData, run: () => T): T {
  household = data.household?.name ?? "";
  try {
    return run();
  } finally {
    household = "";
  }
}

/** Everything in one Excel file, a tab per list. */
export function exportEverything(data: AppData, today: string) {
  gathering = [];
  try {
    inHousehold(data, () => {
      exportBills(data, today);
      exportPayments(data, today);
      exportSubscriptions(data, today);
      exportUpiTransactions(data, today);
      exportMerchantRules(data, today);
      exportVehicles(data, today);
      exportFuelLogs(data, today);
      exportMaintenance(data, today);
      exportVehicleDocuments(data, today);
      exportSavingsGoals(data, today);
      exportSavingsTransactions(data, today);
      exportIncomes(data, today);
      exportMonthPlans(data, today);
      exportSubcategories(data, today);
      exportSettleUp(data, today);
      exportDocuments(data, today);
      exportReminders(data, today);
    });
    downloadXlsx(excelFileName(data.household?.name ?? "", "All data", period ? formatMonth(`${period}-01`) : formatDateLong(today)), gathering);
  } finally {
    gathering = null;
  }
}

// ---------------------------------------------------------------- per-module exports

/** A stored code as words: "in-progress" → "In progress". */
const nice = (code: string | undefined) =>
  code ? code.charAt(0).toUpperCase() + code.slice(1).replace(/[-_]/g, " ") : "";

const person = (data: AppData) => {
  const names = new Map(data.users.map((u) => [u.id, u.name]));
  return (id: Id | undefined) =>
    id ? (names.get(id) ?? "Removed profile") : "";
};

export function exportBills(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "bills",
    today,
    [
      "Name",
      "Category",
      "Amount",
      "Amount type",
      "Repeats",
      "Starts",
      "Ends",
      "Payment method",
      "Priority",
      "Status",
      "Owner",
      "Responsible",
      "Notes",
    ],
    data.bills.map((b) => [
      b.name,
      billCategoryLabel[b.category],
      b.amount,
      nice(b.amountType),
      b.recurrence.frequency === "custom"
        ? `Every ${b.recurrence.intervalDays} days`
        : frequencyLabel[b.recurrence.frequency],
      b.recurrence.startDate,
      b.recurrence.endDate,
      b.paymentMethod ? paymentMethodLabel[b.paymentMethod] : "",
      nice(b.priority),
      nice(b.status),
      who(b.ownerUserId),
      who(b.responsibleUserId),
      b.notes,
    ]),
  );
}

/** Every recorded payment (bills and subscription renewals), newest first. */
export function exportPayments(
  all: AppData,
  today: string,
  kind?: "bill" | "subscription",
) {
  const data = forPeriod(all);
  const who = person(data);
  const bills = new Map(data.bills.map((b) => [b.id, b.name]));
  const subs = new Map(data.subscriptions.map((s) => [s.id, s.name]));
  const occ = new Map(data.occurrences.map((o) => [o.id, o.dueDate]));
  const rows = data.payments
    .filter((p) => !kind || p.itemKind === kind)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn))
    .map((p) => [
      p.paidOn,
      p.itemKind === "bill" ? "Bill" : "Subscription",
      (p.itemKind === "bill" ? bills.get(p.itemId) : subs.get(p.itemId)) ??
        "Deleted item",
      p.occurrenceId ? occ.get(p.occurrenceId) : "",
      p.amount,
      p.method ? paymentMethodLabel[p.method] : "",
      who(p.paidByUserId),
      p.note,
      p.receipt ? p.receipt.fileName : "",
    ]);
  downloadCsv(
    kind === "subscription" ? "renewals" : "payments",
    today,
    [
      "Paid on",
      "Type",
      "Item",
      "For period due",
      "Amount",
      "Method",
      "Paid by",
      "Note",
      "Receipt",
    ],
    rows,
  );
}

export function exportSubscriptions(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "subscriptions",
    today,
    [
      "Name",
      "Category",
      "Price",
      "Billing cycle",
      "Next renewal",
      "Trial ends",
      "Auto-renew",
      "Payment method",
      "Status",
      "Owner",
      "Responsible",
      "Notes",
    ],
    data.subscriptions.map((s) => [
      s.name,
      subscriptionCategoryLabel[s.category] ?? nice(s.category),
      s.price,
      nice(s.billingCycle),
      s.nextRenewalDate,
      s.trialEndsOn,
      nice(s.autoRenew),
      s.paymentMethod ? paymentMethodLabel[s.paymentMethod] : "",
      nice(s.status),
      who(s.ownerUserId),
      who(s.responsibleUserId),
      s.notes,
    ]),
  );
}

export function exportVehicles(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "vehicles",
    today,
    [
      "Name",
      "Type",
      "Registration",
      "Make & model",
      "Purchased",
      "Fuel",
      "Odometer (km)",
      "Owner",
      "Responsible",
    ],
    data.vehicles.map((v) => [
      v.name,
      nice(v.type),
      v.registration,
      v.makeModel,
      v.purchaseDate,
      fuelTypeLabel[v.fuelType],
      v.odometer,
      who(v.ownerUserId),
      who(v.responsibleUserId),
    ]),
  );
}

export function exportFuelLogs(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
  downloadCsv(
    "fuel-log",
    today,
    [
      "Date",
      "Vehicle",
      "Quantity",
      "Unit",
      "Total cost",
      "Odometer (km)",
      "Full tank",
      "Station",
      "Paid by",
    ],
    [...data.fuelLogs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((f) => {
        const v = vehicles.get(f.vehicleId);
        return [
          f.date,
          v?.name ?? "Deleted vehicle",
          f.litres,
          v?.fuelType === "electric" ? "kWh" : "litres",
          f.totalCost,
          f.odometer,
          f.fullTank,
          f.station,
          who(f.paidByUserId ?? v?.responsibleUserId),
        ];
      }),
  );
}

export function exportMaintenance(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
  downloadCsv(
    "vehicle-service",
    today,
    [
      "Date",
      "Vehicle",
      "Type",
      "Work done",
      "Cost",
      "Odometer (km)",
      "Service centre",
      "Next due date",
      "Next due (km)",
      "Paid by",
      "Notes",
    ],
    [...data.maintenance]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((m) => {
        const v = vehicles.get(m.vehicleId);
        return [
          m.date,
          v?.name ?? "Deleted vehicle",
          maintenanceTypeLabel[m.type] ?? nice(m.type),
          m.title,
          m.cost,
          m.odometer,
          m.serviceCentre,
          m.nextDueDate,
          m.nextDueOdometer,
          who(m.paidByUserId ?? v?.responsibleUserId),
          m.notes,
        ];
      }),
  );
}

export function exportVehicleDocuments(data: AppData, today: string) {
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v.name]));
  downloadCsv(
    "vehicle-documents",
    today,
    ["Vehicle", "Document", "Label", "Expires on", "Reference"],
    data.vehicleDocuments.map((d) => [
      vehicles.get(d.vehicleId) ?? "Deleted vehicle",
      documentTypeLabel[d.type] ?? nice(d.type),
      d.label,
      d.expiresOn,
      d.reference,
    ]),
  );
}

export function exportSavingsGoals(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "savings-goals",
    today,
    [
      "Name",
      "Kind",
      "Target",
      "Instalment",
      "Frequency",
      "Schedule",
      "Per month",
      "Target date",
      "Status",
      "Saved so far",
      "SIP current value",
      "Folio",
      "Owner",
      "Responsible",
    ],
    data.savingsGoals.map((g) => {
      const saved = data.savingsTransactions
        .filter((t) => t.goalId === g.id)
        .reduce(
          (s, t) => s + (t.type === "contribution" ? t.amount : -t.amount),
          0,
        );
      return [
        g.name,
        savingsKindLabel[g.kind],
        g.targetAmount || "",
        amountOn(g, today),
        sipFrequencyLabel[frequencyOf(g)],
        scheduleText(g, "").trim(),
        Math.round(monthlyEquivalent(g, today)),
        g.targetDate,
        nice(g.status),
        saved,
        g.currentValue,
        g.folio,
        who(g.ownerUserId),
        who(g.responsibleUserId),
      ];
    }),
  );
}

export function exportSavingsTransactions(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  const goals = new Map(data.savingsGoals.map((g) => [g.id, g.name]));
  downloadCsv(
    "savings-transactions",
    today,
    ["Date", "Goal / SIP", "Type", "Amount", "By", "Note"],
    [...data.savingsTransactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => [
        t.date,
        goals.get(t.goalId) ?? "Deleted goal",
        nice(t.type),
        t.amount,
        who(t.byUserId),
        t.note,
      ]),
  );
}

export function exportUpiTransactions(
  data: AppData,
  today: string,
  list = data.upiTransactions,
) {
  downloadCsv(
    "upi-payments",
    today,
    [
      "Date",
      "Time",
      "Merchant",
      "Original narration",
      "Amount",
      "Direction",
      "Category",
      "UPI reference",
      "Account",
      "Note",
    ],
    list
      .filter((t) => !period || t.date.startsWith(period))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => [
        t.date,
        t.time,
        t.merchantNormalised,
        t.merchantRaw,
        t.amount,
        t.direction === "credit" ? "Money in" : "Money out",
        upiCategoryLabel[t.category],
        t.upiReference,
        t.accountLabel,
        t.note,
      ]),
  );
}

export function exportMerchantRules(data: AppData, today: string) {
  downloadCsv(
    "merchant-rules",
    today,
    ["Merchant", "Category", "Active", "Created", "Updated"],
    data.merchantMappings.map((m) => [
      m.merchantKey,
      upiCategoryLabel[m.category],
      m.isActive,
      m.createdAt.slice(0, 10),
      m.updatedAt.slice(0, 10),
    ]),
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Week-wise or month-wise spending between two dates: one row per period, a column per category.
 * Only confirmed outgoing payments count (same rule as the totals on screen).
 */
export function exportSpendingSummary(
  data: AppData,
  from: string,
  to: string,
  grouping: Grouping,
) {
  const periods = spendingPeriods(data.upiTransactions, from, to, grouping);
  const cats = upiCategories.filter(
    (c) =>
      c.value !== "transfers" && periods.some((p) => p.byCategory[c.value]),
  );
  const label = grouping === "week" ? "Week" : "Month";
  const rows: CsvValue[][] = periods.map((p) => [
    grouping === "week" ? `${formatDateLong(p.start)} to ${formatDateLong(p.end)}` : formatMonth(p.start),
    p.start,
    p.end,
    ...cats.map((c) => round2(p.byCategory[c.value] ?? 0)),
    round2(p.total),
    p.count,
  ]);
  rows.push([
    "Total",
    from,
    to,
    ...cats.map((c) =>
      round2(periods.reduce((s, p) => s + (p.byCategory[c.value] ?? 0), 0)),
    ),
    round2(periods.reduce((s, p) => s + p.total, 0)),
    periods.reduce((s, p) => s + p.count, 0),
  ]);
  const title = `UPI spending ${grouping === "week" ? "week" : "month"}-wise`;
  const range = `${formatDateLong(from)} to ${formatDateLong(to)}`;
  downloadXlsx(excelFileName(title, range), [
    {
      name: grouping === "week" ? "By week" : "By month",
      title: `${title} · ${range}`,
      notes: ["Confirmed outgoing UPI payments only, the same as the totals on screen."],
      columns: [
        { header: label, type: "text" },
        { header: "From", type: "date" },
        { header: "To", type: "date" },
        ...cats.map((c) => ({ header: c.label, type: "money" as const })),
        { header: "Total spent", type: "money" },
        { header: "Payments", type: "number" },
      ],
      // The last row is the totals row: shown in bold.
      rows: rows.map((r, i) => (i === rows.length - 1 ? r.map((v) => ({ v, tone: "bold" as const })) : r)),
    },
  ]);
}

/** Every UPI payment between two dates, with the week and month it falls in. */
export function exportUpiRange(data: AppData, from: string, to: string) {
  const who = person(data);
  const list = data.upiTransactions
    .filter((t) => t.date >= from && t.date <= to)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ?? "").localeCompare(b.time ?? ""),
    );
  const range = `${formatDateLong(from)} to ${formatDateLong(to)}`;
  downloadXlsx(excelFileName("UPI payments", range), [
    {
      name: "UPI payments",
      title: `UPI payments · ${range}`,
      notes: [`${list.length} payments`],
      columns: ([
        "Date",
        "Time",
        "Week starting",
        "Month",
        "Merchant",
        "Original narration",
        "Amount",
        "Direction",
        "Category",
        "Status",
        "Counted as spending",
        "UPI reference",
        "Account",
        "Person",
        "Note",
      ] as string[]).map((header) => ({ header, total: header === "Amount" })),
      rows: list.map((t) => [
        t.date,
        t.time,
        weekStartOf(t.date),
        formatMonth(t.date),
        t.merchantNormalised,
        t.merchantRaw,
        t.amount,
        t.direction === "credit" ? "Money in" : "Money out",
        upiCategoryLabel[t.category],
        reviewStatusLabel[t.reviewStatus],
        countsAsSpending(t) ? "Yes" : "No",
        t.upiReference,
        t.accountLabel,
        who(t.paidByUserId),
        t.note,
      ]),
    },
  ]);
}

export function exportIncomes(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  downloadCsv(
    "incomes",
    today,
    ["Source", "Kind", "Amount", "Received on", "Repeats monthly", "Ended on", "Person", "Notes"],
    [...data.incomes]
      .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))
      .map((i) => [
        i.source,
        incomeKindLabel[i.kind],
        i.amount,
        i.receivedOn,
        i.repeatsMonthly,
        i.endedOn,
        who(i.receivedByUserId),
        i.notes,
      ]),
  );
}

export function exportDocuments(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "documents",
    today,
    ["Title", "Kind", "Number (IDs: last 4 only)", "Belongs to", "Issued on", "Expires on", "Remind (days before)", "File attached", "Notes", "Added by"],
    [...data.documents]
      .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"))
      .map((d) => [
        d.title,
        householdDocumentKindLabel[d.kind],
        d.number,
        who(d.holderUserId) || "Whole household",
        d.issuedOn,
        d.expiresOn,
        d.reminderDaysBefore.join(", "),
        !!d.file,
        d.notes,
        who(d.ownerUserId),
      ]),
  );
}

export function exportSettleUp(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  downloadCsv(
    "settle-up",
    today,
    ["Date", "Kind", "What", "Amount", "Paid by", "Owed by", "Status", "Query", "Note"],
    [...owingLines(data)]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((l) => [
        l.date,
        l.kind === "settlement" ? "Paid back" : l.payment ? "Paid someone else's bill" : "Shared expense",
        l.title,
        l.amount,
        who(l.paidByUserId),
        who(l.forUserId),
        l.query ? "Queried" : "Counts",
        l.query ? `${who(l.query.byUserId)}: ${l.query.reason}` : "",
        l.entry?.note,
      ]),
  );
}

export function exportReminders(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  downloadCsv(
    "reminders",
    today,
    ["Date", "Reminder", "Time", "Status", "Notes", "Added by"],
    [...data.customReminders]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => [
        r.date,
        r.title,
        r.reminderTime ?? "",
        nice(data.reminderResolutions[r.id]) || (r.date < today ? "Past" : r.date === today ? "Today" : "Upcoming"),
        r.notes,
        who(r.ownerUserId),
      ]),
  );
}

/** Each month's plan, a row per category, with the salaries it remembered. */
export function exportMonthPlans(all: AppData, today: string) {
  const data = forPeriod(all);
  const who = person(data);
  const rows: CsvValue[][] = [];
  for (const p of [...data.monthPlans].sort((a, b) => b.id.localeCompare(a.id))) {
    const month = formatMonth(`${p.id}-01`);
    for (const a of p.amounts) rows.push([month, `Plan (${everyLabel(everyOf(a))})`, planCategory[a.category as PlanCategory]?.label ?? a.category, a.amount, who(p.updatedByUserId)]);
    for (const s of p.salaries) rows.push([month, "Salary", who(s.userId), s.amount, who(p.updatedByUserId)]);
  }
  downloadCsv("month-plans", today, ["Month", "Line", "Category / person", "Amount", "Last changed by"], rows);
}

export function exportSubcategories(data: AppData, today: string) {
  const groups: [SubGroup, string][] = [
    ...planCategories.map((c): [SubGroup, string] => [c.value, c.label]),
    ...Object.entries(notSpendingGroups).map(([k, g]): [SubGroup, string] => [k as SubGroup, `${g.label} (not spending)`]),
  ];
  const rows: CsvValue[][] = groups.flatMap(([group, label]) =>
    subcategoriesOf(data, group, true).map((s) => [label, s.name, s.builtIn ? "Ready-made" : "Added", s.hidden ? "Hidden" : "Shown"]),
  );
  downloadCsv("subcategories", today, ["Category", "Subcategory", "Type", "Shown"], rows);
}
