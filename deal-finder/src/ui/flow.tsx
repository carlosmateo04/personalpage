'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton } from './parts'

export interface Question {
  id: string
  title: string
  hint?: ReactNode
  body: ReactNode
  /** False while the answer is still missing. */
  ready: boolean
  /** When set, the question can be left for later with this button. */
  skip?: string
}

/** One question per screen, with progress at the top and one main button at the bottom. */
export function Flow({
  questions,
  onDone,
  onExit,
  doneLabel = 'Continue',
}: {
  questions: Question[]
  onDone: () => void
  onExit?: () => void
  doneLabel?: string
}) {
  const [at, setAt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const index = Math.min(at, questions.length - 1)
  const q = questions[index]!
  const last = index === questions.length - 1
  const forward = () => (last ? onDone() : setAt(index + 1))

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [q.id])

  return (
    <form
      className="flow"
      onSubmit={(e) => {
        e.preventDefault()
        if (q.ready) forward()
      }}
    >
      <header className="flow-top">
        {index > 0 ? (
          <IconButton name="back" label="Previous question" onClick={() => setAt(index - 1)} />
        ) : onExit ? (
          <IconButton name="close" label="Close" onClick={onExit} />
        ) : (
          <span className="icon-btn" />
        )}
        <div
          className="progress"
          role="progressbar"
          aria-label="Progress"
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-valuenow={index + 1}
        >
          <i style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
        </div>
      </header>
      <main key={q.id} className="flow-main">
        <h1 ref={heading} tabIndex={-1}>
          {q.title}
        </h1>
        {q.hint && <p className="hint">{q.hint}</p>}
        {q.body}
      </main>
      <footer className="flow-foot">
        <Button onClick={forward} disabled={!q.ready}>
          {last ? doneLabel : 'Continue'}
        </Button>
        {q.skip && !q.ready && (
          <button type="button" className="quiet" onClick={forward}>
            {q.skip}
          </button>
        )}
      </footer>
    </form>
  )
}
