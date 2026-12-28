import type { Tone } from './plan'

/** Colours by meaning, the same on every budget screen: green saved, amber close, red over, blue in progress. */
export const toneStyle: Record<Tone, { box: string; text: string; bar: string }> = {
  saved: { box: 'bg-emerald-50 ring-emerald-200 text-emerald-800', text: 'text-emerald-700', bar: 'bg-emerald-500' },
  less: { box: 'bg-emerald-50 ring-emerald-200 text-emerald-800', text: 'text-emerald-700', bar: 'bg-emerald-500' },
  'on-track': { box: 'bg-brand-50 ring-brand-200 text-brand-800', text: 'text-brand-700', bar: 'bg-brand-500' },
  even: { box: 'bg-slate-50 ring-slate-200 text-slate-700', text: 'text-slate-600', bar: 'bg-slate-400' },
  warn: { box: 'bg-amber-50 ring-amber-200 text-amber-800', text: 'text-amber-700', bar: 'bg-amber-500' },
  more: { box: 'bg-amber-50 ring-amber-200 text-amber-800', text: 'text-amber-700', bar: 'bg-amber-500' },
  over: { box: 'bg-rose-50 ring-rose-200 text-rose-800', text: 'text-rose-700', bar: 'bg-rose-500' },
}
