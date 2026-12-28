import { Sparkles } from 'lucide-react'
import type { CategoryMessage } from '../lib/plan'
import { toneStyle } from '../lib/toneStyle'
import { cx } from './ui'

export function MessageBanner({ message, className }: { message: CategoryMessage; className?: string }) {
  return (
    <div className={cx('flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm font-medium ring-1 ring-inset', toneStyle[message.tone].box, className)} role="status">
      <Sparkles className="mt-0.5 size-4 shrink-0 opacity-70" />
      <p>{message.text}</p>
    </div>
  )
}
