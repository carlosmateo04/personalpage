'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { Button, IconButton } from './parts'
import { returnToQuestion, showQuestion, useQuestion } from './router'

export interface Question {
  id: string
  title: string
  hint?: ReactNode
  /** A question answered with one tap gets `next`, calls it after saving the answer and needs no button below. */
  body: ReactNode | ((next: () => void) => ReactNode)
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
  label,
}: {
  questions: Question[]
  /** Should end with `leaveTo`, so Back does not return to an answered question. */
  onDone: () => void
  onExit?: () => void
  doneLabel?: string
  /** What the questions are about. */
  label?: ReactNode
}) {
  const inAddress = useQuestion()
  const heading = useRef<HTMLHeadingElement>(null)
  /** The last question, kept on screen while `leaveTo` walks back over the earlier ones. */
  const leavingFrom = useRef<number | null>(null)
  const at = leavingFrom.current ?? inAddress
  // A question cannot be reached past one that must be answered, for example after a reload emptied it.
  const blocked = questions.findIndex((q) => !q.ready && !q.skip)
  const index = Math.max(0, Math.min(at, blocked === -1 ? questions.length - 1 : blocked))
  const q = questions[index]!
  const last = index === questions.length - 1

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [q.id])

  // Otherwise answering the question in the way would jump straight to the one in the address.
  const stray = inAddress > index && leavingFrom.current === null
  useEffect(() => {
    if (stray) returnToQuestion(index)
  }, [stray, index])

  const back = () => (inAddress === index ? window.history.back() : showQuestion(index - 1))
  const forward = () => {
    if (!last) return showQuestion(index + 1)
    if (leavingFrom.current !== null) return
    leavingFrom.current = index
    onDone()
  }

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
          <IconButton name="back" label="Previous question" onClick={back} />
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
        {label && <p className="flow-label">{label}</p>}
      </header>
      <main key={q.id} className="flow-main">
        <h1 ref={heading} tabIndex={-1}>
          {q.title}
        </h1>
        {q.hint && <p className="hint">{q.hint}</p>}
        {typeof q.body === 'function' ? q.body(forward) : q.body}
      </main>
      {typeof q.body !== 'function' && <footer className="flow-foot">
        <Button onClick={forward} disabled={!q.ready}>
          {last ? doneLabel : 'Continue'}
        </Button>
        {q.skip && !q.ready && (
          <button type="button" className="quiet" onClick={forward}>
            {q.skip}
          </button>
        )}
      </footer>}
    </form>
  )
}
