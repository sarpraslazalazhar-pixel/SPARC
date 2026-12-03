import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

interface CountUpNumberProps {
    value: number;
    durationMs?: number;
    className?: string;
}

/**
 * Counts up smoothly from 0 once on initial mount using requestAnimationFrame.
 * Respects prefers-reduced-motion and renders exact value immediately when disabled.
 */
export const CountUpNumber: React.FC<CountUpNumberProps> = ({
    value,
    durationMs = 560,
    className,
}) => {
    const shouldReduceMotion = Boolean(useReducedMotion());
    const [displayValue, setDisplayValue] = useState<number>(() => (shouldReduceMotion ? value : 0));
    const hasRunRef = useRef(false);

    useEffect(() => {
        if (shouldReduceMotion || hasRunRef.current || value === 0) {
            setDisplayValue(value);
            hasRunRef.current = true;
            return;
        }

        let rafId = 0;
        const start = performance.now();

        const step = (now: number) => {
            const elapsed = now - start;
            const progress = Math.min(1, elapsed / durationMs);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplayValue(Math.round(value * eased));

            if (progress < 1) {
                rafId = requestAnimationFrame(step);
            } else {
                hasRunRef.current = true;
                setDisplayValue(value);
            }
        };

        rafId = requestAnimationFrame(step);
        return () => cancelAnimationFrame(rafId);
    }, [value, durationMs, shouldReduceMotion]);

    return <span className={className}>{displayValue.toLocaleString('id-ID')}</span>;
};
