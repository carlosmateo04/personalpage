# Stoop

Finds houses to renovate and rent in Baltimore City and County. After eight one-tap questions it goes
through the houses for sale, estimates value, rent and repairs, and shows the few that pass one test: after
the renovation, can one refinance loan pay back everything borrowed and spent, and can the rent carry it?
When none does it says so and shows what came closest.

It lives in its own folder and shares nothing with the streaming app in the rest of this repository.

## Run it

```bash
cd deal-finder
npm install
npm run hunt       # finds houses and writes public/houses.json
npm run dev        # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run hunt` | Asks every source once, about 15 seconds. Run it every morning |
| `npm test` | Every calculation, verdict, explanation, saving and backup test |
| `npm run typecheck` | Types only |
| `npm run build && npm start` | The production app, installable on a phone |
| `npm run preview` | The same app as static files in `preview/`, with the houses found last |

To install it on a phone it must be served over HTTPS. On Vercel, set the project's root directory to
`deal-finder`.

## The hunt

| Source | Gives | Needs |
| --- | --- | --- |
| Baltimore City open data | The City's own houses for sale, vacant notices, rehab permits | Nothing |
| Maryland property records | Sizes, assessments, and what renovated houses sold for | Nothing |
| HUD | Fair market rent by ZIP code and bedrooms | Nothing |
| RentCast | Houses for sale by agents and owners | `RENTCAST_API_KEY`, or a proxy that adds the `X-Api-Key` header |

RentCast allows 50 free requests a month and charges after that. The hunt stops at `RENTCAST_MONTHLY_CAP`
(45 unless set), counted in `public/houses.json`, so keep that file between runs. A source that fails keeps
its last houses, and the app shows the error with the day it last answered. Zillow, Redfin, LoopNet and
HomeSteps are not used: their terms do not allow it.

To add a source, write one file in `src/finder/sources/` and merge it in `src/finder/run.ts`.

## Where things are

```
src/engine/     Every money calculation. No other folder does arithmetic on money.
  plan.ts         Loans, limits, refinance and rent for one plan
  scenarios.ts    Stress test, late refinance, sale instead
  assess.ts       Verdicts, limits and the search for a price that works
  explain.ts      The steps behind each figure, proven by tests to produce it
  estimates.ts    Value from renovated sales nearby, rent from HUD, tax and repair cost
src/finder/     Asks the sources, merges them, keeps price history. Runs outside the app
src/data/       recommend.ts chooses the houses. Deals, sources, checks, settings, backup, device storage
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
- The standard is never lowered to fill the screen. At most five houses are recommended a day.
- A value is the low figure from renovated houses sold nearby. Each hunt tests this way of valuing on houses
  that really sold and shows how far off it was.
- Nobody has seen a found house, so how much work it needs is a guess with its reason beside it. It can be
  Check first at best until I confirm the facts.
- "Before you close" checks do not hold back a Go, but the app says the deal is not ready to close. A
  problem found in any check does hold it back.
- A record that cannot be saved, such as a photo on a full phone, never holds back the others.
- A warning stays on screen until every change is really saved. Data that cannot be opened is never
  shown as an empty app or written over.

## Data

Everything I enter stays in the browser's own storage on one device. Save a backup from **Me**.
This repository is public: never commit a backup, a price book, a real address or
`public/houses.json`.
