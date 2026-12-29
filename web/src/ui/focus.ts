import { useEffect, useRef, type RefObject } from 'react';

/** Takes the keyboard to a panel's heading when it opens, and back to where it was when it closes. */
export function useFocusTrip(shown: string | null): RefObject<HTMLHeadingElement | null> {
  const heading = useRef<HTMLHeadingElement>(null);
  const cameFrom = useRef<Element | null>(null);
  useEffect(() => {
    if (shown) { cameFrom.current ??= document.activeElement; heading.current?.focus(); return; }
    // When something else has opened meanwhile, the keyboard is there already.
    const isLost = document.activeElement === null || document.activeElement === document.body;
    if (isLost && cameFrom.current instanceof HTMLElement) cameFrom.current.focus();
    cameFrom.current = null;
  }, [shown]);
  return heading;
}
