import { useEffect } from "react";

/**
 * Locks body scroll while a modal (or any overlay) is mounted,
 * and restores the original scroll position when it unmounts.
 *
 * Usage: call unconditionally inside the modal component body.
 *   useBodyScrollLock();
 */
export function useBodyScrollLock(): void {
  useEffect(() => {
    const { body } = document;
    // Remember the current scroll offset so we can restore it on close.
    const scrollY = window.scrollY;
    const previousOverflow = body.style.overflow;
    const previousPosition = body.style.position;
    const previousTop = body.style.top;
    const previousWidth = body.style.width;

    // Fix the body in place so it cannot scroll while the modal is open.
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";

    return () => {
      // Restore original styles.
      body.style.overflow = previousOverflow;
      body.style.position = previousPosition;
      body.style.top = previousTop;
      body.style.width = previousWidth;
      // Jump back to where the user was.
      window.scrollTo(0, scrollY);
    };
  }, []);
}
