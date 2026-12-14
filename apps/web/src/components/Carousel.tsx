import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type CarouselProps = {
  label: string;
  items: ReactNode[];
  autoplay?: boolean;
};

/**
 * Carrossel acessivel: arrasto nativo, setas, indicadores, navegacao por teclado.
 * Autoplay e opcional e pausa em hover, em foco e com prefers-reduced-motion.
 */
export function Carousel({ label, items, autoplay = false }: CarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  const scrollToIndex = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const clamped = Math.max(0, Math.min(index, items.length - 1));
    const child = track.children[clamped] as HTMLElement | undefined;
    if (child) {
      track.scrollTo({ left: child.offsetLeft - track.offsetLeft, behavior: "smooth" });
    }
  }, [items.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const onScroll = () => {
      const children = Array.from(track.children) as HTMLElement[];
      const center = track.scrollLeft + track.clientWidth / 2;
      let closest = 0;
      let min = Number.POSITIVE_INFINITY;
      children.forEach((child, index) => {
        const childCenter = child.offsetLeft - track.offsetLeft + child.clientWidth / 2;
        const distance = Math.abs(childCenter - center);
        if (distance < min) {
          min = distance;
          closest = index;
        }
      });
      setActive(closest);
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    return () => track.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!autoplay || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const timer = window.setInterval(() => {
      const next = active + 1 >= items.length ? 0 : active + 1;
      scrollToIndex(next);
    }, 6000);

    return () => window.clearInterval(timer);
  }, [autoplay, paused, active, items.length, scrollToIndex]);

  return (
    <div
      className="flex flex-col gap-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="flex items-center justify-between gap-4">
        <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">{label}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-[4px] border border-stone text-ink transition-colors hover:bg-linen disabled:opacity-40"
            aria-label="Item anterior"
            onClick={() => scrollToIndex(active - 1)}
            disabled={active === 0}
          >
            ←
          </button>
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-[4px] border border-stone text-ink transition-colors hover:bg-linen disabled:opacity-40"
            aria-label="Próximo item"
            onClick={() => scrollToIndex(active + 1)}
            disabled={active >= items.length - 1}
          >
            →
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        tabIndex={0}
        role="region"
        aria-roledescription="carrossel"
        aria-label={label}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            scrollToIndex(active + 1);
          }
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            scrollToIndex(active - 1);
          }
        }}
      >
        {items.map((item, index) => (
          <div
            key={index}
            className={cn(
              "w-[85%] shrink-0 snap-start sm:w-[calc(50%-8px)] lg:w-[calc(33.333%-11px)]",
            )}
          >
            {item}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2" role="tablist" aria-label="Ir para item">
        {items.map((_, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            aria-selected={index === active}
            aria-label={`Item ${index + 1} de ${items.length}`}
            onClick={() => scrollToIndex(index)}
            className={cn(
              "h-2 w-2 rounded-full border border-stone",
              index === active ? "bg-ink" : "bg-transparent",
            )}
          />
        ))}
      </div>
    </div>
  );
}
