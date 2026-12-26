import { ReactNode, useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export type RevealVariant = 'up' | 'left' | 'right' | 'scale' | 'clip';

interface ScrollRevealProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  variant?: RevealVariant;
}

/**
 * GSAP ScrollTrigger entrance wrapper. Content stays visible by default when JS/motion
 * is disabled; hidden initial state is applied cleanly in useLayoutEffect.
 */
export function ScrollReveal({
  children,
  className = '',
  delayMs = 0,
  variant = 'up',
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = gsap.context(() => {
      const fromVars: gsap.TweenVars =
        variant === 'left'
          ? { opacity: 0, x: -36, y: 10 }
          : variant === 'right'
            ? { opacity: 0, x: 36, y: 10 }
            : variant === 'scale'
              ? { opacity: 0, scale: 0.96, y: 20 }
              : { opacity: 0, y: 32 };

      gsap.set(el, fromVars);
      gsap.to(el, {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        duration: 0.36,
        delay: Math.min(delayMs, 120) / 1000,
        ease: 'power2.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: el,
          start: 'top 94%',
          once: true,
        },
      });
    }, el);

    return () => ctx.revert();
  }, [delayMs, variant]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

