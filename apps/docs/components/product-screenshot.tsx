const screenshotNames = [
  'hero',
  'model-picker',
  'computer-panel',
  'approval-card',
  'marketplace',
  'composio-multi-account',
  'context-menu',
  'app-settings',
  'ubuntu-computer-panel',
  'docs-onboarding',
  'docs-engine-detection',
  'docs-fresh-bot',
  'docs-model-picker',
  'docs-computer-panel',
  'docs-connected-apps',
  'docs-automations',
  'docs-my-cloud-compare',
  'docs-my-cloud-strip',
  'docs-my-cloud-switcher',
] as const;

type ScreenshotName = (typeof screenshotNames)[number];

export function ProductScreenshot({
  name,
  alt,
  caption,
  position = 'center',
}: {
  name: ScreenshotName;
  alt: string;
  caption?: string;
  position?: 'center' | 'top';
}) {
  return (
    <figure className="mengbot-product-shot">
      <div className="mengbot-product-shot-frame">
        <img
          src={`/screenshots/${name}.png`}
          alt={alt}
          loading="lazy"
          className={position === 'top' ? 'object-top' : 'object-center'}
        />
        <span className="mengbot-product-shot-badge" aria-hidden="true">
          界面示意 · Illustrative UI
        </span>
      </div>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
