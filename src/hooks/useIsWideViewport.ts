import { useEffect, useState } from "react";

export function useIsWideViewport(minWidthPx = 768): boolean {
  const query = `(min-width: ${minWidthPx}px)`;
  const [isWide, setIsWide] = useState<boolean>(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mq = window.matchMedia(query);
    setIsWide(mq.matches);
    const listener = (event: MediaQueryListEvent) => setIsWide(event.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [query]);

  return isWide;
}
