export type CheckStatus = 'not_checked' | 'clear' | 'problem' | 'needs_person'

/**
 * `before_offer` checks hold a deal at "Check first".
 * `before_closing` checks must be finished by people before the deal is ready to close.
 */
export const CHECKS = [
  { id: 'refinance_lender', when: 'before_offer' },
  { id: 'ownership', when: 'before_offer' },
  { id: 'ground_rent', when: 'before_offer' },
  { id: 'violations', when: 'before_offer' },
  { id: 'permits', when: 'before_offer' },
  { id: 'flood', when: 'before_offer' },
  { id: 'lead', when: 'before_offer' },
  { id: 'rental_license', when: 'before_offer' },
  { id: 'occupant', when: 'before_offer' },
  { id: 'vacant_insurance', when: 'before_offer' },
  { id: 'title_search', when: 'before_closing' },
  { id: 'inspection', when: 'before_closing' },
  { id: 'lender_approval', when: 'before_closing' },
] as const

export type CheckId = (typeof CHECKS)[number]['id']
