type WordmarkProps = {
  /** Unique per page: the second "e" is cut with an SVG clip path. */
  clipId: string;
  className?: string;
  /** Colour of the second "d" (the plus one). Defaults to the page's --pd, else brand teal. */
  accent?: string;
};

/** The bidden monoline wordmark. Decorative: label the link around it. */
export default function Wordmark({ clipId, className, accent = 'var(--pd, #006B5F)' }: WordmarkProps) {
  return (
    <svg
      className={className}
      viewBox="-1 8 206 58"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <path clipRule="evenodd" d="M112 4H172V70H112ZM134 48L164 48.5L164 75Z" />
        </clipPath>
      </defs>
      <g fill="currentColor">
        <path
          fillRule="evenodd"
          d="M7.7 48a14.3 14.3 0 1 0 28.6 0a14.3 14.3 0 1 0 -28.6 0ZM12.3 48a9.7 10.4 0 1 1 19.4 0a9.7 10.4 0 1 1 -19.4 0ZM51.7 48a14.3 14.3 0 1 0 28.6 0a14.3 14.3 0 1 0 -28.6 0ZM56.3 48a9.7 10.4 0 1 1 19.4 0a9.7 10.4 0 1 1 -19.4 0Z"
        />
        <path
          fillRule="evenodd"
          clipPath={`url(#${clipId})`}
          d="M119.7 48a14.3 14.3 0 1 0 28.6 0a14.3 14.3 0 1 0 -28.6 0ZM124.3 48a9.7 10.4 0 1 1 19.4 0a9.7 10.4 0 1 1 -19.4 0Z"
        />
        <circle cx="44" cy="28" r="3.13" />
        <circle cx="196" cy="57.2" r="3.4" />
      </g>
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path
          strokeWidth="4.6"
          d="M10 60V22C10 15 3 13 3 18C3 22 8 23 10 20M44 37V60M78 14V60M156 36V60M180 49V57C180 63 187 63 189 58"
        />
        <path strokeWidth="3.2" d="M122 48H146M156 48a12 12 0 0 1 24 0" />
      </g>
      <path
        style={{ fill: accent }}
        fillRule="evenodd"
        d="M85.7 48a14.3 14.3 0 1 0 28.6 0a14.3 14.3 0 1 0 -28.6 0ZM90.3 48a9.7 10.4 0 1 1 19.4 0a9.7 10.4 0 1 1 -19.4 0Z"
      />
      <path fill="none" style={{ stroke: accent }} strokeWidth="4.6" strokeLinecap="round" d="M112 14V60" />
    </svg>
  );
}
