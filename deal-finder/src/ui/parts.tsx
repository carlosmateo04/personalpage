'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Verdict } from '@/engine'
import { number, parseNumber, toFraction } from '@/format'
import { Icon, type IconName } from './art'
import { VERDICTS } from './copy'

// --- Buttons ------------------------------------------------------------------------

export function Button({
  children,
  onClick,
  kind = 'main',
  disabled,
  icon,
}: {
  children: ReactNode
  onClick: () => void
  kind?: 'main' | 'plain' | 'danger'
  disabled?: boolean
  icon?: IconName
}) {
  return (
    <button type="button" className={`btn btn-${kind}`} onClick={onClick} disabled={disabled}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

export function IconButton({ name, label, onClick }: { name: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} onClick={onClick}>
      <Icon name={name} size={26} />
    </button>
  )
}

/** One choice out of a few, as tappable chips. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: T; name: string }[]
  value: T | null
  onChange: (id: T) => void
}) {
  const name = useId()
  return (
    <fieldset className="chips">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o.id} className="chip">
            <input type="radio" name={name} checked={o.id === value} onChange={() => onChange(o.id)} />
            <span>{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Large choices that each need a sentence. */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: T; name: string; note?: ReactNode }[]
  value: T | null
  onChange: (id: T) => void
}) {
  const name = useId()
  return (
    <fieldset className="choices">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.id} className="choice">
          <input type="radio" name={name} checked={o.id === value} onChange={() => onChange(o.id)} />
          <span className="choice-body">
            <strong>{o.name}</strong>
            {o.note && <span>{o.note}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

// --- Verdict ---------------------------------------------------------------------------

const VERDICT_ICON: Record<Verdict, IconName> = { go: 'check', negotiate: 'tag', check_first: 'search', pass: 'stop' }

export function VerdictBadge({ verdict, big }: { verdict: Verdict; big?: boolean }) {
  return (
    <span className={`verdict verdict-${verdict}${big ? ' verdict-big' : ''}`}>
      <Icon name={VERDICT_ICON[verdict]} size={big ? 26 : 18} />
      {VERDICTS[verdict].name}
    </span>
  )
}

// --- Number entry ------------------------------------------------------------------------

export type Unit = 'money' | 'percent' | 'months' | 'years' | 'points' | 'ratio'

const isShare = (unit: Unit) => unit === 'percent' || unit === 'points'
const SUFFIX: Record<Unit, string> = { money: '', percent: '%', months: 'mo', years: 'yr', points: 'pts', ratio: '' }

function asTyped(value: number | null, unit: Unit): string {
  if (value === null) return ''
  return number(isShare(unit) ? value * 100 : value)
}

/** Adds commas while typing without moving the cursor away from the digit just typed. */
function withCommas(text: string): string {
  const [whole = '', ...rest] = text.replace(/[^\d.]/g, '').split('.')
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return rest.length > 0 ? `${grouped}.${rest.join('')}` : grouped
}

/**
 * A number the person types. An empty box means "not known" and is reported as `null`.
 * `big` is the single answer on a question screen; otherwise it is a row in a list.
 */
export function NumberField({
  label,
  value,
  unit,
  onChange,
  big,
  hint,
  max,
  optional,
  required,
  onLeave,
}: {
  label: string
  value: number | null
  unit: Unit
  onChange: (value: number | null) => void
  big?: boolean
  hint?: string
  /** Largest value that makes sense, in the unit shown (75 for 75%). */
  max?: number
  optional?: boolean
  /** Can never be empty: without a usable answer it goes back to the one it had. */
  required?: boolean
  onLeave?: () => void
}) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  const held = useRef(value)
  const [text, setText] = useState(() => asTyped(value, unit))
  const [tooBig, setTooBig] = useState(false)

  // Follow changes made elsewhere, but never rewrite what is being typed.
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(asTyped(value, unit))
  }, [value, unit])

  function type(raw: string, caret: number) {
    const next = withCommas(raw)
    const digitsBefore = raw.slice(0, caret).replace(/[^\d.]/g, '').length
    setText(next)
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el || document.activeElement !== el) return
      let at = 0
      for (let seen = 0; at < next.length && seen < digitsBefore; at++) if (next[at] !== ',') seen++
      el.setSelectionRange(at, at)
    })
    const parsed = parseNumber(next)
    const over = parsed !== null && max !== undefined && parsed > max
    setTooBig(over)
    // A number that makes no sense is no answer. Half of it, as typed so far, is not one either.
    if (over || parsed === null) onChange(required ? held.current : null)
    else onChange(isShare(unit) ? toFraction(parsed) : parsed)
  }

  const note = tooBig ? `The most this can be is ${number(max!)}${SUFFIX[unit]}.` : hint
  return (
    <div className={`${big ? 'field-big' : 'field-row'}${tooBig ? ' field-bad' : ''}`}>
      <label htmlFor={id} className={big ? 'sr-only' : undefined}>
        {label}
        {optional && value === null && <span className="tag">optional</span>}
      </label>
      <span className="field-box" onClick={() => ref.current?.focus()}>
        {unit === 'money' && <span aria-hidden="true">$</span>}
        <input
          ref={ref}
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder={value !== null ? asTyped(value, unit) : big ? '0' : '?'}
          value={text}
          // Keeps the $ or % beside the number instead of at the far edge.
          style={big ? { width: `${Math.max(1, text.length) + 0.6}ch` } : undefined}
          aria-invalid={tooBig}
          aria-describedby={note ? `${id}-note` : undefined}
          onChange={(e) => type(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onFocus={(e) => {
            held.current = value
            e.target.select()
          }}
          onBlur={() => {
            onLeave?.()
            if (tooBig && !required) return
            setTooBig(false)
            setText(asTyped(value, unit))
          }}
        />
        {SUFFIX[unit] && <span aria-hidden="true">{SUFFIX[unit]}</span>}
      </span>
      {note && (
        <p id={`${id}-note`} className="field-note" role={tooBig ? 'alert' : undefined}>
          {note}
        </p>
      )}
    </div>
  )
}

export function Slider({
  label,
  value,
  shown,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  shown: string
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}) {
  const id = useId()
  const clamp = (n: number) => Math.min(max, Math.max(min, Number(n.toFixed(6))))
  const filled = max > min ? ((value - min) / (max - min)) * 100 : 0
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{shown}</output>
      <div className="slider-row">
        <button type="button" className="nudge" aria-label={`Lower ${label}`} onClick={() => onChange(clamp(value - step))}>
          <Icon name="minus" size={18} />
        </button>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={shown}
          style={{ '--filled': `${Math.min(100, Math.max(0, filled))}%` } as React.CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <button type="button" className="nudge" aria-label={`Raise ${label}`} onClick={() => onChange(clamp(value + step))}>
          <Icon name="plus" size={18} />
        </button>
      </div>
    </div>
  )
}

// --- Sheets ---------------------------------------------------------------------------------

/** A warning that appears while I type. It moves into view, because the bottom bar could cover it. */
export function Warning({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Not returned: newer browsers answer with a promise, which is no way to clean up an effect.
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div ref={ref} className="warn" role="status">
      {children}
    </div>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Closing before the sheet leaves the page is what sends focus back to the button that opened it.
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
    return () => el?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <header>
          <h2 id={titleId}>{title}</h2>
          <IconButton name="close" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

export function Confetti() {
  const colors = ['var(--go)', 'var(--sky)', 'var(--check)', 'var(--orange)', 'var(--violet)']
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 26 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: colors[i % colors.length],
            animationDelay: `${(i % 9) * 60}ms`,
            rotate: `${(i * 53) % 180}deg`,
          }}
        />
      ))}
    </div>
  )
}
