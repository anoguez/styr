import type { ReactNode } from 'react'

/** The cards pinned under the agent chat (an approval, a question) share these pieces. */

/** A card's status line: a dot and its words, in the warning colour. */
export function StatusLabel({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-col-review-text)]">
      <span aria-hidden className="bg-col-review size-1.5 rounded-full" />
      {children}
    </div>
  )
}

/** The waiting card's frame: the card colour with a warning-tinted border. */
export const waitingCard = 'border-col-review/35 bg-card rounded-[14px] border p-4'

export const primaryButton =
  'bg-accent hover:bg-accent/90 disabled:bg-raised disabled:text-faint inline-flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold text-[var(--color-on-accent)]'

export const secondaryButton =
  'border-edge-strong bg-raised text-ink hover:bg-raised/70 disabled:text-faint inline-flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-[14px] font-semibold'

/** A quiet text button under a card's main actions ("Answer in Terminal"). */
export const cardLink =
  'text-faint hover:text-ink inline-flex min-h-8 items-center justify-center rounded-[10px] px-3 text-[12.5px] font-medium disabled:opacity-50'

export const keyHint = 'font-mono text-[10.5px] font-normal opacity-70'
