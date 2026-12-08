'use client';

import React, { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'motion/react';

interface AnimatedCounterProps {
  value: number;
  suffix?: string;
  localeFormat?: boolean;
  zeroFallback?: string;
}

export default function AnimatedCounter({
  value,
  suffix = '',
  localeFormat = false,
  zeroFallback,
}: AnimatedCounterProps) {
  const shouldReduceMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const prevRef = useRef(0);

  useEffect(() => {
    if (shouldReduceMotion) {
      prevRef.current = value;
      return;
    }

    const from = prevRef.current;
    if (from === value) return;

    const controls = animate(from, value, {
      duration: 0.55,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        setDisplayValue(Math.round(latest));
      },
      onComplete: () => {
        prevRef.current = value;
      },
    });

    return () => {
      controls.stop();
      prevRef.current = value;
    };
  }, [value, shouldReduceMotion]);

  const rendered = shouldReduceMotion ? value : displayValue;

  if (value === 0 && zeroFallback !== undefined) {
    return <span className="tabular-nums">{zeroFallback}</span>;
  }

  const formatted = localeFormat ? rendered.toLocaleString() : String(rendered);
  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}
