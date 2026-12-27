import type { StepId } from '@/data/deal'

export type Mood = 'happy' | 'thinking' | 'stop' | 'cheer'

/** Marble, a hermit crab who carries a Baltimore rowhouse for a shell. */
export function Marble({ mood = 'happy', size = 120 }: { mood?: Mood; size?: number }) {
  const eyes = { happy: [0, 0], thinking: [2.5, -3], stop: [0, 1], cheer: [0, -2] }[mood]
  const mouth = {
    happy: 'M44 105 q8 8 16 0',
    thinking: 'M47 108 h10',
    stop: 'M45 110 q7 -6 14 0',
    cheer: 'M43 103 q9 14 18 0 z',
  }[mood]
  const claws = {
    happy: ['rotate(-14 20 88)', 'rotate(10 84 92)'],
    thinking: ['rotate(-14 20 88)', 'translate(-14 6) rotate(-30 84 92)'],
    stop: ['translate(12 2) rotate(38 20 88)', 'translate(-10 0) rotate(-42 84 92)'],
    cheer: ['translate(-2 -16) rotate(-34 20 88)', 'translate(4 -18) rotate(30 84 92)'],
  }[mood]
  return (
    <svg className={`marble marble-${mood}`} width={size} height={size * 0.9} viewBox="0 0 160 144" aria-hidden="true">
      <g transform="rotate(9 110 70)">
        <rect x="70" y="22" width="74" height="96" rx="5" fill="var(--sky)" />
        <path d="M70 60h74M70 72h74M70 84h74M70 96h74M70 108h74" stroke="var(--sky-edge)" strokeWidth="1.6" opacity=".45" />
        <path d="M64 12h86v8l-6 6H70l-6-6z" fill="#fff" stroke="var(--sky-edge)" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M76 26v7M88 26v7M100 26v7M112 26v7M124 26v7M136 26v7" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        {[80, 101, 122].map((x) => (
          <rect key={x} x={x} y="42" width="13" height="19" rx="6" fill="#FFD766" stroke="#fff" strokeWidth="2.5" />
        ))}
        <rect x="116" y="76" width="18" height="34" rx="9" fill="#fff" />
        <rect x="119" y="79" width="12" height="31" rx="6" fill="#D92D23" />
        <rect x="110" y="108" width="30" height="5" rx="2" fill="#fff" />
        <rect x="106" y="113" width="38" height="5" rx="2" fill="#E6EDF1" />
      </g>
      <g stroke="#C94A22" strokeWidth="6" strokeLinecap="round" fill="none">
        <path d="M28 118l-9 13M43 124l-5 14M64 124l4 14M79 119l9 12" />
      </g>
      <g className="claw" transform={claws[0]}>
        <path d="M30 100L20 88" stroke="#F0652F" strokeWidth="9" strokeLinecap="round" />
        <path d="M22 92c-15 0-20-13-13-24 3 5 6 7 10 8 0-5 2-9 6-12 9 8 9 26-3 28z" fill="#FF7A45" stroke="#C94A22" strokeWidth="2.5" strokeLinejoin="round" />
      </g>
      <path d="M43 86L38 64M60 86l5-22" stroke="#F0652F" strokeWidth="6" strokeLinecap="round" />
      <ellipse cx="52" cy="104" rx="37" ry="25" fill="#FF7A45" stroke="#C94A22" strokeWidth="2.5" />
      <ellipse cx="33" cy="107" rx="5" ry="3.4" fill="#FFB08A" />
      <ellipse cx="72" cy="107" rx="5" ry="3.4" fill="#FFB08A" />
      <path d={mouth} fill={mood === 'cheer' ? '#7A1F0C' : 'none'} stroke="#7A1F0C" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      {[38, 65].map((x) => (
        <g key={x}>
          <circle cx={x} cy="60" r="11" fill="#fff" stroke="#C94A22" strokeWidth="2.5" />
          <circle cx={x + eyes[0]!} cy={60 + eyes[1]!} r="5" fill="#14242E" />
          <circle cx={x + eyes[0]! + 1.8} cy={58 + eyes[1]!} r="1.7" fill="#fff" />
        </g>
      ))}
      <g className="claw" transform={claws[1]}>
        <path d="M76 104l10-10" stroke="#F0652F" strokeWidth="8" strokeLinecap="round" />
        <path d="M84 97c12 2 18-8 14-18-3 4-5 5-8 5 0-4-1-7-4-10-8 5-10 20-2 23z" fill="#FF7A45" stroke="#C94A22" strokeWidth="2.5" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

const HOUSE_PAINT: Record<StepId, [wall: string, edge: string]> = {
  value: ['#36A6EE', '#0F6BAA'],
  rent: ['#FF9A3D', '#C2610C'],
  repairs: ['#FFCB3D', '#C28A00'],
  funding: ['#9B78E8', '#6338B8'],
  refinance: ['#36C5B0', '#0D8372'],
  checks: ['#F58AA8', '#BE4568'],
  decision: ['#5DB4EF', '#1C74AE'],
}

const CORNICES: Record<StepId, string> = {
  value: 'M8 18h68v7H8zM12 11h60v7H12z',
  rent: 'M8 18h68v7H8zM14 18l28-13 28 13z',
  repairs: 'M8 18h68v7H8zM18 12h12v6H18zM36 7h12v11H36zM54 12h12v6H54z',
  funding: 'M8 18h68v7H8zM14 18q28-24 56 0z',
  refinance: 'M8 18h68v7H8zM12 6h12v12H12zM60 6h12v12H60zM24 12h36v6H24z',
  checks: 'M8 18h68v7H8zM16 18v-6h10v6zM37 18v-6h10v6zM58 18v-6h10v6z',
  decision: 'M8 18h68v7H8zM10 18l14-10h36l14 10z',
}

/**
 * One house on the street per step. Its windows light up when the step is done.
 * The last house has a big front door, painted with the verdict's colour.
 */
export function Rowhouse({ step, done, door }: { step: StepId; done: boolean; door?: string }) {
  const [wall, edge] = done ? HOUSE_PAINT[step] : ['var(--house-off)', 'var(--house-off-edge)']
  const glass = done ? '#FFF3BF' : 'var(--house-glass)'
  return (
    <svg className="rowhouse" viewBox="0 0 84 104" aria-hidden="true">
      <path d={CORNICES[step]} fill={edge} />
      <rect x="12" y="25" width="60" height="62" fill={wall} />
      <path d="M12 60h60" stroke={edge} strokeWidth="2" opacity=".5" />
      {(step === 'decision' ? [18, 54] : [18, 36, 54]).map((x) => (
        <rect key={x} x={x} y="32" width="12" height="19" rx="6" fill={glass} stroke="#fff" strokeWidth="2" />
      ))}
      {step === 'decision' ? (
        <>
          <rect x="29" y="38" width="26" height="49" rx="13" fill="#fff" />
          <rect x="33" y="42" width="18" height="45" rx="9" fill={door ?? edge} />
          <circle cx="47" cy="68" r="1.8" fill="#fff" />
        </>
      ) : (
        <>
          <rect x="18" y="66" width="22" height="14" rx="3" fill={glass} stroke="#fff" strokeWidth="2" />
          <rect x="49" y="62" width="17" height="25" rx="8" fill="#fff" />
          <rect x="52" y="65" width="11" height="22" rx="5.5" fill={edge} />
        </>
      )}
      <g fill="#fff" stroke="var(--stone)" strokeWidth="1.5">
        <rect x={step === 'decision' ? 25 : 43} y="86" width={step === 'decision' ? 34 : 29} height="5.5" rx="1.5" />
        <rect x={step === 'decision' ? 21 : 39} y="91" width={step === 'decision' ? 42 : 37} height="5.5" rx="1.5" />
        <rect x={step === 'decision' ? 17 : 35} y="96" width={step === 'decision' ? 50 : 45} height="5.5" rx="1.5" />
      </g>
    </svg>
  )
}

const ICONS = {
  check: 'M5 13l5 5L19.5 7',
  tag: 'M4 12V5a1 1 0 011-1h7l8 8-8 8zM8.5 8.5h.01',
  search: 'M11 17a6 6 0 100-12 6 6 0 000 12zM15.5 15.5L20 20',
  stop: 'M7 7l10 10M17 7L7 17',
  back: 'M14.5 5L8 12l6.5 7',
  next: 'M9.5 5l6.5 7-6.5 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  camera: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4z',
  house: 'M4 11.5L12 5l8 6.5V20h-5.5v-5h-5v5H4z',
  person: 'M12 11.5a3.7 3.7 0 100-7.4 3.7 3.7 0 000 7.4zM4.8 20c.8-3.7 3.6-5.6 7.2-5.6s6.4 1.9 7.2 5.6',
  link: 'M10 14l8.5-8.5M13 5h6v6M17 14v5H5V7h5',
  undo: 'M8.5 5L4 9.5 8.5 14M4 9.5h10a5.5 5.5 0 010 11h-3',
} as const
export type IconName = keyof typeof ICONS

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  )
}
