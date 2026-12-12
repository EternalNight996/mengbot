/** MengBot's own mark: the app icon's deep purple tile, warm peach ring and cream face at row-icon size, so MengBot's
 * own gateway reads as first-party instead of borrowing a guest brand. */
export function MengBotMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" role="presentation">
      <rect width="24" height="24" rx="6.5" fill="#2A1B4A" />
      <circle cx="12" cy="12" r="7.4" fill="none" stroke="#FFB47A" strokeWidth="1.3" opacity="0.85" />
      <rect x="7.4" y="8" width="9.2" height="8" rx="2.6" fill="#FFF3E4" />
      <circle cx="10.3" cy="11.6" r="0.95" fill="#2A1B4A" />
      <circle cx="13.7" cy="11.6" r="0.95" fill="#2A1B4A" />
      <path d="M10.5 13.8c.6.55 1.5.75 3 0" stroke="#2A1B4A" strokeWidth="0.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}
