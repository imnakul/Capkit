"use client";

import { motion, useReducedMotion, type TargetAndTransition } from "framer-motion";
import type { ReactNode } from "react";

type RevealProps = {
  children: ReactNode;
  className?: string;
  delay?: number;
  /** Vertical offset in px the element rises from. */
  y?: number;
  scale?: number;
  /** "mount" animates on load (hero); "inView" waits until the element scrolls in. */
  trigger?: "mount" | "inView";
};

/**
 * Framer "appear" effect: a 0.9s spring with no bounce from transparent and offset.
 * Reduced motion keeps only a short fade.
 */
export function Reveal({
  children,
  className,
  delay = 0,
  y = 24,
  scale = 1,
  trigger = "inView",
}: RevealProps): React.JSX.Element {
  const prefersReducedMotion = useReducedMotion();
  const hidden: TargetAndTransition = prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y, scale };
  const shown: TargetAndTransition = { opacity: 1, y: 0, scale: 1 };
  const transition = prefersReducedMotion
    ? { duration: 0.2 }
    : { type: "spring" as const, duration: 0.9, bounce: 0, delay };

  return (
    <motion.div
      className={className}
      initial={hidden}
      {...(trigger === "mount"
        ? { animate: shown }
        : { whileInView: shown, viewport: { once: true, amount: 0.2 } })}
      transition={transition}
    >
      {children}
    </motion.div>
  );
}
