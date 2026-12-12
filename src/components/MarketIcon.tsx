/** The Market's own mark: a peach storefront on the app icon's deep purple tile. Its fixed brand colours set it apart
 * from the generic link-out arrow the rest of the app uses, so the storefront reads as MengBot's own. */
export function MarketIcon({ size = 18 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" role="presentation">
    <rect width="24" height="24" rx="6.5" fill="#2A1B4A" />
    <path d="M4.9 9.1 6.4 5.6h11.2l1.5 3.5" fill="none" stroke="#FFB47A" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M5.9 9.1h12.2v8.2a1.2 1.2 0 0 1-1.2 1.2H7.1a1.2 1.2 0 0 1-1.2-1.2V9.1Z" fill="#FFB47A" />
    <path d="M9.7 13.1h4.6v5.4H9.7Z" fill="#2A1B4A" />
  </svg>;
}
