import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type PillProps = {
  children: ReactNode;
  href?: string;
  variant?: "fill" | "outline";
  size?: "md" | "lg";
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
};

const base =
  "inline-flex items-center justify-center gap-2 rounded-full border font-display uppercase tracking-[0.06em] transition-colors";

const variants = {
  fill: "border-gold bg-gold text-clove hover:bg-gold/90",
  outline: "border-gold bg-transparent text-gold hover:bg-gold/10",
};

const sizes = {
  md: "px-5 py-2.5 text-sm",
  lg: "px-6 py-3.5 text-base",
};

export function Pill({
  children,
  href,
  variant = "outline",
  size = "md",
  className,
  onClick,
  ariaLabel,
}: PillProps) {
  const classes = cn(base, variants[variant], sizes[size], className);

  if (href) {
    return (
      <a href={href} className={classes} aria-label={ariaLabel} onClick={onClick}>
        {children}
      </a>
    );
  }

  return (
    <button type="button" className={classes} aria-label={ariaLabel} onClick={onClick}>
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "dark",
}: {
  children: ReactNode;
  tone?: "dark" | "gold";
}) {
  const classes =
    tone === "gold"
      ? "bg-gold text-clove"
      : "border border-cardamom bg-spice text-gold";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-display text-[11px] uppercase tracking-[0.12em]",
        classes,
      )}
    >
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
  deep = false,
}: {
  children: ReactNode;
  className?: string;
  deep?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[6px] p-6",
        deep ? "bg-clove" : "bg-spice",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  support,
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  support?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={cn("flex flex-col gap-4", align === "center" && "items-center text-center")}>
      {eyebrow ? (
        <p className="text-[11px] uppercase tracking-[0.16em] opacity-80">{eyebrow}</p>
      ) : null}
      <h2 className="font-display text-4xl uppercase leading-[0.92] tracking-[-0.01em] sm:text-5xl lg:text-6xl">
        {title}
      </h2>
      {support ? (
        <p className="max-w-[52ch] text-base leading-relaxed opacity-90">{support}</p>
      ) : null}
    </div>
  );
}

export function Divider() {
  return <hr className="border-0 border-t border-dotted border-gold/40" />;
}
