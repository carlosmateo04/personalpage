'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { Button, IconButton } from './parts'
import { questionIn, useQuestion, withQuestion } from './router'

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
  label,
}: {
  questions: Question[]
  /** Should replace this screen, so Back does not return to an answered question. */
  onDone: () => void
  onExit?: () => void
  doneLabel?: string
  /** What the questions are about. */
  label?: ReactNode
}) {
  const inAddress = useQuestion()
  const heading = useRef<HTMLHeadingElement>(null)
  /** The last question, kept on screen while the address already walks back over the earlier ones. */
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

  const show = (question: number) => {
    window.location.hash = withQuestion(window.location.hash, question)
  }
  const back = () => (inAddress === index ? window.history.back() : show(index - 1))
  const forward = () => {
    if (!last) return show(index + 1)
    if (leavingFrom.current !== null) return
    leavingFrom.current = index
    if (inAddress !== index || index === 0) return onDone()
    // Walk back over the earlier questions first, so Back from the next screen leaves them all behind.
    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.removeEventListener('hashchange', finish)
      onDone()
    }
    window.addEventListener('hashchange', finish)
    window.history.go(-index)
    setTimeout(finish, 600)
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
