import { useState } from 'react'
import { relationships } from '../lib/locale'
import { Input, Select } from './ui'

const CUSTOM = '__custom'

/**
 * A relationship to choose from the list, or "Custom" to type one (Cousin, Aunt, Flatmate…).
 * A saved value that isn't in the list (typed earlier, or from an older version) opens as custom.
 * `optional`: offers "Not set" (an empty value).
 */
export function RelationshipPicker({ value, onChange, optional, label = 'Relationship' }: { value: string; onChange: (v: string) => void; optional?: boolean; label?: string }) {
  // Once "Custom" is picked the box stays, even while typing a word from the list ("Sister" on the way to "Sister-in-law").
  const [picked, setPicked] = useState(false)
  const custom = picked || (!!value && !relationships.includes(value))
  return (
    <div className="space-y-2">
      <Select
        value={custom ? CUSTOM : value}
        aria-label={label}
        onChange={(e) => {
          if (e.target.value === CUSTOM) {
            setPicked(true)
            onChange('')
          } else {
            setPicked(false)
            onChange(e.target.value)
          }
        }}
      >
        {optional && <option value="">Not set</option>}
        {relationships.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
        <option value={CUSTOM}>Custom (type your own)</option>
      </Select>
      {custom && (
        <Input value={value} onChange={(e) => onChange(e.target.value.slice(0, 40))} placeholder="e.g. Cousin" aria-label={`${label} (custom)`} autoFocus maxLength={40} />
      )}
    </div>
  )
}
