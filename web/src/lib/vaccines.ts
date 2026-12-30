import { addDays, addMonths } from './dates'
import type { ISODate } from '../types'

/** One visit on the childhood schedule, counted from the birth date. */
export interface VaccineVisit {
  key: string
  /** "6 weeks", "9 months", "4–6 years". */
  age: string
  weeks?: number
  months?: number
  vaccines: string
}

/**
 * A childhood immunisation schedule as commonly followed in India (Indian Academy of Pediatrics, 2023).
 * It's a starting point: the pediatrician's own dates come first, and the app says so wherever it shows them.
 */
export const vaccineSchedule: VaccineVisit[] = [
  { key: 'birth', age: 'At birth', weeks: 0, vaccines: 'BCG, OPV 0, Hepatitis B 1' },
  { key: '6w', age: '6 weeks', weeks: 6, vaccines: 'DTwP/DTaP 1, IPV 1, Hib 1, Hepatitis B 2, Rotavirus 1, PCV 1' },
  { key: '10w', age: '10 weeks', weeks: 10, vaccines: 'DTwP/DTaP 2, IPV 2, Hib 2, Hepatitis B 3, Rotavirus 2, PCV 2' },
  { key: '14w', age: '14 weeks', weeks: 14, vaccines: 'DTwP/DTaP 3, IPV 3, Hib 3, Hepatitis B 4, Rotavirus 3, PCV 3' },
  { key: '6m', age: '6 months', months: 6, vaccines: 'Influenza 1, Typhoid conjugate (6–9 months)' },
  { key: '7m', age: '7 months', months: 7, vaccines: 'Influenza 2' },
  { key: '9m', age: '9 months', months: 9, vaccines: 'MMR 1' },
  { key: '12m', age: '12 months', months: 12, vaccines: 'Hepatitis A 1' },
  { key: '15m', age: '15 months', months: 15, vaccines: 'MMR 2, Varicella 1, PCV booster' },
  { key: '16m', age: '16–18 months', months: 16, vaccines: 'DTwP/DTaP booster 1, IPV booster 1, Hib booster 1' },
  { key: '18m', age: '18–19 months', months: 18, vaccines: 'Hepatitis A 2, Varicella 2' },
  { key: '2y', age: '2 years', months: 24, vaccines: 'Influenza (yearly from now)' },
  { key: '4y', age: '4–6 years', months: 48, vaccines: 'DTwP/DTaP booster 2, IPV booster 2, MMR 3' },
  { key: '9y', age: '9–14 years', months: 108, vaccines: 'HPV (2 doses)' },
  { key: '10y', age: '10–12 years', months: 120, vaccines: 'Tdap/Td' },
]

export const vaccineSource = 'Based on the Indian Academy of Pediatrics schedule (2023). Your pediatrician’s dates come first.'

/** When a visit falls for a child born on this date. */
export function visitDate(birthDate: ISODate, v: VaccineVisit): ISODate {
  return v.months !== undefined ? addMonths(birthDate, v.months) : addDays(birthDate, (v.weeks ?? 0) * 7)
}

/** The reminder title for a visit, so the same visit isn't added twice. */
export const vaccineTitle = (name: string, v: VaccineVisit) => `${name}’s vaccines · ${v.age}`
