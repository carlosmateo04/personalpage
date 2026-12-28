const SHORT: Record<string, string> = {
  STREET: 'ST', AVENUE: 'AVE', AV: 'AVE', ROAD: 'RD', DRIVE: 'DR', COURT: 'CT', LANE: 'LN', PLACE: 'PL', TERRACE: 'TER',
  TERR: 'TER', CIRCLE: 'CIR', BOULEVARD: 'BLVD', PARKWAY: 'PKWY', HIGHWAY: 'HWY', SQUARE: 'SQ', TRAIL: 'TRL', ALLEY: 'ALY',
  NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', UNIT: 'UNIT', APT: 'UNIT', APARTMENT: 'UNIT', '#': 'UNIT',
}

/** The street address as public records write it: capitals, short words, no punctuation. */
export function plainAddress(address: string): string {
  return address
    .toUpperCase()
    .replace(/#/g, ' # ')
    .replace(/[^A-Z0-9# ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word) => SHORT[word] ?? word)
    .join(' ')
}

/** Names one house whatever source it comes from. Only small letters and digits, so it also fits in a link. */
export function addressKey(address: string, zip: string): string {
  return (zip.slice(0, 5) + plainAddress(address).replace(/ /g, '')).toLowerCase().slice(0, 40)
}

export function tidyAddress(address: string): string {
  const text = address.trim().replace(/\s+/g, ' ')
  if (text !== text.toUpperCase()) return text
  return text.toLowerCase().replace(/(^|[ -])([a-z])/g, (all) => all.toUpperCase())
}
