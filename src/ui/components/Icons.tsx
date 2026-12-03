/** Small line icons, drawn in currentColor. Decorative: the button around them carries the label. */
const Svg = ({ children, size = 22 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {children}
  </svg>
)

export const FirstIcon = () => (
  <Svg>
    <path d="M6 5v14M18 6l-8 6 8 6V6z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
  </Svg>
)
export const PrevIcon = () => (
  <Svg>
    <path d="M16 6l-8 6 8 6V6z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </Svg>
)
export const NextIcon = () => (
  <Svg>
    <path d="M8 6l8 6-8 6V6z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </Svg>
)
export const LastIcon = () => (
  <Svg>
    <path d="M18 5v14M6 6l8 6-8 6V6z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
  </Svg>
)
export const FlipIcon = () => (
  <Svg>
    <path
      d="M7 4v14M7 18l-3-3M7 18l3-3M17 20V6M17 6l-3 3M17 6l3 3"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
)
export const BackIcon = () => (
  <Svg size={20}>
    <path d="M15 18l-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
)
export const PlusIcon = () => (
  <Svg size={16}>
    <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </Svg>
)
export const ChevronIcon = () => (
  <Svg size={18}>
    <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
)
