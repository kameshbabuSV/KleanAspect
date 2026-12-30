import type { Dependent, Id, ISODate } from '../types'

/** Suggestions for the relationship box; anything else can be typed. */
export const relationshipSuggestions = ['Son', 'Daughter', 'Father', 'Mother', 'Parents', 'Brother', 'Sister', 'Grandparent', 'In-laws']

/** "Ravi (Brother)", or just the name. */
export function dependentLabel(d: Pick<Dependent, 'name' | 'relationship'>): string {
  return d.relationship ? `${d.name} (${d.relationship})` : d.name
}

export function dependentName(list: Dependent[], id: Id | undefined): string | undefined {
  return id ? list.find((d) => d.id === id)?.name : undefined
}

/** "8 months old", "3 years old"; undefined without a birth date or before it. */
export function ageLabel(birthDate: ISODate | undefined, today: ISODate): string | undefined {
  if (!birthDate || birthDate > today) return undefined
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  const months = (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0)
  if (months < 1) return 'Under a month old'
  if (months < 24) return `${months} month${months === 1 ? '' : 's'} old`
  return `${Math.floor(months / 12)} years old`
}
