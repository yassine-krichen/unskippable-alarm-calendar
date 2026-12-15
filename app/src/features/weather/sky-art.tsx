import { cn } from '@/lib/utils';

import { SKY_LABELS, type Sky } from './forecast';

/**
 * A small flat drawing of the sky: sun or moon, clouds, drops, flakes, a bolt. Its colours are the --sky-*
 * tokens in index.css, so it sits well in both themes.
 */
export function SkyArt({ sky, night = false, className }: { sky: Sky; night?: boolean; className?: string }) {
  const sunny = sky === 'clear' || sky === 'partly';
  const cloudy = sky !== 'clear';
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={SKY_LABELS[sky]} className={cn('shrink-0', className)}>
      {sunny && !night ? (
        <g transform={sky === 'partly' ? 'translate(9 -8)' : undefined}>
          <circle cx="32" cy="32" r="13" fill="var(--sky-sun)" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
            <rect key={angle} x="30.5" y="7" width="3" height="8" rx="1.5" fill="var(--sky-sun)" transform={`rotate(${angle} 32 32)`} />
          ))}
        </g>
      ) : null}
      {sunny && night ? (
        <path d="M38 14a18 18 0 1 0 14 29a15 15 0 0 1-14-29z" fill="var(--sky-moon)" />
      ) : null}
      {cloudy ? (
        <path
          d="M18 48a11 11 0 0 1-1-22a14 14 0 0 1 27-2a12 12 0 0 1 3 24z"
          fill={sky === 'storm' || sky === 'rain' ? 'var(--sky-cloud-dark)' : 'var(--sky-cloud)'}
        />
      ) : null}
      {sky === 'rain' ? (
        <g stroke="var(--sky-water)" strokeWidth="3" strokeLinecap="round">
          <path d="M22 52l-3 7M33 52l-3 7M44 52l-3 7" />
        </g>
      ) : null}
      {sky === 'storm' ? <path d="M33 42l-9 13h7l-3 9l12-15h-7l4-7z" fill="var(--sky-sun)" /> : null}
      {sky === 'snow' ? (
        <g fill="var(--sky-water)">
          <circle cx="22" cy="55" r="3" />
          <circle cx="33" cy="59" r="3" />
          <circle cx="44" cy="55" r="3" />
        </g>
      ) : null}
      {sky === 'fog' ? (
        <g stroke="var(--sky-cloud-dark)" strokeWidth="3" strokeLinecap="round">
          <path d="M14 54h30M22 60h28" />
        </g>
      ) : null}
    </svg>
  );
}
