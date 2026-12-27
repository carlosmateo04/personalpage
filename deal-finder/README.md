# Stoop

Tests one question for every house: after the renovation, can one refinance loan pay back everything
borrowed and spent, and can the rent carry that loan?

This is phase 1: the calculator, the one-loan view and manual entry. It needs no accounts or keys.
It lives in its own folder and shares nothing with the streaming app in the rest of this repository.

## Run it

```bash
cd deal-finder
npm install
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | Every calculation, verdict, explanation, saving and backup test |
| `npm run typecheck` | Types only |
| `npm run build && npm start` | The production app, installable on a phone |
| `npm run preview` | The same app as static files in `preview/` |

To install it on a phone it must be served over HTTPS. On Vercel, set the project's root directory to
`deal-finder`.

## Where things are

```
src/engine/     Every money calculation. No other folder does arithmetic on money.
  plan.ts         Loans, limits, refinance and rent for one plan
  scenarios.ts    Stress test, late refinance, sale instead
  assess.ts       Verdicts, limits and the search for a price that works
  explain.ts      The steps behind each figure, proven by tests to produce it
src/data/       Deals, sources, checks, settings, backup, device storage
src/ui/         Screens. copy.ts holds the words for results
```

## Rules the code keeps

- A missing value is `null` and stops the verdict. It is never read as zero.
- Every figure stores its source and date. A guess about the price, value, rent, renovation, taxes,
  insurance or the empty house, or an unverified loan term, cannot lead to Go.
- Planning numbers such as vacancy and contingency cannot be confirmed in advance. They never hold back a
  Go, but Checks and Decision name the ones I changed.
- A different lender, or a second loan that covers more, starts the permission and approvals over.
- Typing over a number drops its source. A new loan term is no longer the lender's quote.
- An optional figure that is not known, such as ground rent, is named as left out and holds back a Go.
- Limits are compared in whole dollars, as they are shown.
- Decisions use the low or middle value and rent. The high figure is only shown.
- The stress test reruns the whole plan with higher costs, so both loans grow with the overrun, as in the
  worked example. The app also shows the cash needed if neither lender raises its loan.
- "Before you close" checks do not hold back a Go, but the app says the deal is not ready to close. A
  problem found in any check does hold it back.
- A record that cannot be saved, such as a photo on a full phone, never holds back the others.
- A warning stays on screen until every change is really saved. Data that cannot be opened is never
  shown as an empty app or written over.

## Data

Phase 1 keeps everything in the browser's own storage on one device. Save a backup from **Me**.
This repository is public: never commit a backup, a price book or a real address.
