type WordmarkProps = {
  className?: string;
  /** Colour of the second "d" (the plus one). Defaults to the page's --pd, else brand teal. */
  accent?: string;
};

/**
 * The bidden wordmark: one even stroke, second "d" in the accent colour.
 * Source: `public/brand/bidden-wordmark.svg`. Decorative: label the link around it.
 * For a faint version, fade the whole svg with `opacity`, not a see-through colour:
 * the letters overlap where bowls meet stems, and the overlaps would show darker.
 */
export default function Wordmark({ className, accent = 'var(--pd, #006B5F)' }: WordmarkProps) {
  return (
    <svg className={className} viewBox="-2 8 212 58" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="22" cy="48" r="12" />
        <path d="M10 60V21C10 11 2 12 2 17C2 21 6 23 10 20M45 36V60" />
        <circle cx="68" cy="48" r="12" />
        <path d="M80 14V60" />
        <path d="M161 36V60M161 48a12 12 0 0 1 24 0v7q0 8 8 4" />
        <path transform="translate(4 0)" d="M143 56A12 12 0 1 1 146 48H122" />
      </g>
      <g fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: accent }}>
        <circle cx="103" cy="48" r="12" />
        <path d="M115 14V60" />
      </g>
      <g fill="currentColor">
        <circle cx="45" cy="26.5" r="2.88" />
        <circle cx="202" cy="59" r="2.655" />
      </g>
    </svg>
  );
}
