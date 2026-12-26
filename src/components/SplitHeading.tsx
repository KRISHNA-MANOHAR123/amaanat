import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

interface SplitHeadingProps {
  lines: Array<{ text: string; italic?: boolean; className?: string }>;
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
  immediate?: boolean;
  delayMs?: number;
}

/**
 * GSAP ScrollTrigger masked word-by-word heading reveal.
 * Visible by default in DOM; initial hidden transform is applied inside useLayoutEffect.
 */
export function SplitHeading({
  lines,
  as = 'h2',
  className = '',
  immediate = false,
  delayMs = 0,
}: SplitHeadingProps) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = gsap.context(() => {
      const words = el.querySelectorAll<HTMLElement>('.split-w > span');
      if (words.length === 0) return;

      gsap.set(words, { yPercent: 112 });

      if (immediate) {
        gsap.to(words, {
          yPercent: 0,
          duration: 0.42,
          stagger: 0.025,
          delay: delayMs / 1000,
          ease: 'power2.out',
          clearProps: 'willChange',
        });
      } else {
        gsap.to(words, {
          yPercent: 0,
          duration: 0.42,
          stagger: 0.025,
          ease: 'power2.out',
          clearProps: 'willChange',
          scrollTrigger: {
            trigger: el,
            start: 'top 94%',
            once: true,
          },
        });
      }
    }, el);

    return () => ctx.revert();
  }, [immediate, delayMs]);

  const Tag = as;

  return (
    <Tag
      ref={ref}
      className={`split-heading ${className}`}
      aria-label={lines.map((l) => l.text).join(' ')}
    >
      {lines.map((line, lineIdx) => {
        const words = line.text.trim().split(/\s+/);
        return (
          <span
            key={lineIdx}
            className={`${lineIdx > 0 ? 'block' : ''} ${line.italic ? 'italic' : ''} ${line.className ?? ''}`}
          >
            {words.map((word, wIdx) => (
              <span key={`${lineIdx}-${wIdx}`} className="split-w" aria-hidden="true">
                <span>{word}</span>
                {wIdx < words.length - 1 ? '\u00A0' : ''}
              </span>
            ))}
          </span>
        );
      })}
    </Tag>
  );
}

