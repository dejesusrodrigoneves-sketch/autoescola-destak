import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { currentTheme, toggleTheme, watchTheme } from "@/lib/theme";

/* ============================================================================
   Design System: Cursor — warm parchment editorial (docs/DESIGN-fix.md)
   Referência visual: docs/mockups/cursor.html
   Regra: nenhum componente escreve cor literal; só tokens/classes deste tema.
   Radius universal 4px (modais 8px). Headlines peso <= 500, sem uppercase.
   Ember é acento de texto/link — nunca fundo de botão/surface.
   ============================================================================ */

/* ---------------------------------------------------------------------------
   BUTTON — variants do mockup: primary(ink), secondary(linen), ghost, amber,
   forest, danger(crimson). Radius 4px universal.
   --------------------------------------------------------------------------- */
type ButtonVariant = "primary" | "secondary" | "ghost" | "amber" | "forest" | "danger";
type ButtonSize = "sm" | "md" | "lg";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-[4px] font-ui font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "border border-ink bg-ink text-parchment hover:bg-driftwood hover:border-driftwood",
  secondary: "border border-linen bg-linen text-ink hover:bg-stone hover:border-stone",
  ghost: "border border-transparent bg-transparent text-ink opacity-70 hover:opacity-100",
  amber: "border border-amber bg-amber text-parchment hover:brightness-110",
  forest: "border border-forest bg-forest text-parchment hover:brightness-110",
  danger: "border border-crimson bg-crimson text-parchment hover:brightness-110",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-[13px]",
  md: "px-4 py-2 text-sm",
  lg: "px-5 py-2.5 text-base",
};

export function Button({
  children,
  variant = "primary",
  size = "md",
  block = false,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(buttonBase, buttonVariants[variant], buttonSizes[size], block && "w-full", className)}
      {...props}
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------------------
   BADGE — tons do mockup (default/success/warning/error/amber/forest)
   --------------------------------------------------------------------------- */
type BadgeTone = "default" | "success" | "warning" | "error" | "amber" | "forest";
type BadgeSize = "sm" | "md" | "lg";

const badgeBase =
  "inline-flex items-center gap-1.5 rounded-[4px] border font-mono uppercase tracking-[0.004em]";

const badgeTones: Record<BadgeTone, string> = {
  default: "border-linen bg-linen text-ink",
  success: "border-forest/25 bg-forest/10 text-forest",
  warning: "border-amber/25 bg-amber/10 text-amber",
  error: "border-crimson/25 bg-crimson/10 text-crimson",
  amber: "border-amber bg-amber text-parchment",
  forest: "border-forest bg-forest text-parchment",
};

const badgeSizes: Record<BadgeSize, string> = {
  sm: "px-2 py-0.5 text-[11px]",
  md: "px-2.5 py-1 text-xs",
  lg: "px-3 py-1.5 text-[13px]",
};

export function Badge({
  children,
  tone = "default",
  size = "md",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  size?: BadgeSize;
  className?: string;
}) {
  return <span className={cn(badgeBase, badgeTones[tone], badgeSizes[size], className)}>{children}</span>;
}

/* ---------------------------------------------------------------------------
   CARD — bone + hairline stone + sombra warm; elevated = linen
   --------------------------------------------------------------------------- */
export function Card({
  children,
  className,
  elevated = false,
  hoverable = false,
}: {
  children: ReactNode;
  className?: string;
  /** superfície linen (maior destaque) em vez de bone */
  elevated?: boolean;
  /** hover eleva a sombra */
  hoverable?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[4px] border shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.08)] transition-shadow duration-200",
        elevated ? "border-linen bg-linen" : "border-stone bg-bone",
        hoverable && "hover:shadow-[0_25px_50px_-12px_rgba(0,0,0,0.18),0_0_0_1px_rgba(38,37,30,0.10)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   SECTION HEADING — eyebrow mono + título peso 400 + apoio driftwood
   --------------------------------------------------------------------------- */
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
    <div className={cn("flex flex-col gap-3", align === "center" && "items-center text-center")}>
      {eyebrow ? <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">{eyebrow}</p> : null}
      <h2 className="text-[clamp(28px,5vw,44px)] leading-[1.1] tracking-[-0.02em] text-ink">{title}</h2>
      {support ? <p className="max-w-[52ch] text-sm leading-relaxed text-driftwood">{support}</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   DIVIDER — hairline stone (substitui o tracejado dourado legado)
   --------------------------------------------------------------------------- */
export function Divider() {
  return <hr className="border-0 border-t border-stone" />;
}

/* ---------------------------------------------------------------------------
   FIELD — label + controle + erro/dica (checkout, admin, auth)
   --------------------------------------------------------------------------- */
const fieldControl =
  "w-full rounded-[4px] border border-stone bg-bone px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20 disabled:cursor-not-allowed disabled:opacity-60";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className,
}: {
  label?: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label ? (
        <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
          {label}
        </label>
      ) : null}
      {children}
      {error ? <p className="text-[13px] text-crimson">{error}</p> : null}
      {!error && hint ? <p className="text-[13px] text-mist">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldControl, className)} {...props} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldControl, "min-h-[96px] resize-y", className)} {...props} />;
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(fieldControl, "appearance-none pr-9", className)} {...props} />;
}

/* ---------------------------------------------------------------------------
   TABS — navegação por abas (admin shell, filtros)
   --------------------------------------------------------------------------- */
export function Tabs({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex gap-1 overflow-x-auto border-b border-stone">
      {items.map((item) => (
        <button
          key={item.id}
          role="tab"
          type="button"
          aria-selected={item.id === value}
          onClick={() => onChange(item.id)}
          className={cn(
            "whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors",
            item.id === value
              ? "border-ink text-ink"
              : "border-transparent text-mist hover:border-stone hover:text-driftwood",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   TOAST — feedback inline (success/info/error)
   --------------------------------------------------------------------------- */
export function Toast({
  tone = "info",
  title,
  children,
}: {
  tone?: "success" | "info" | "error";
  title: string;
  children?: ReactNode;
}) {
  const rail = tone === "success" ? "border-l-forest" : tone === "error" ? "border-l-crimson" : "border-l-ink";
  return (
    <div className={cn("flex gap-3 rounded-[4px] border border-stone border-l-4 bg-bone p-4", rail)}>
      <div>
        <p className="text-sm font-medium text-ink">{title}</p>
        {children ? <div className="mt-0.5 text-[13px] text-driftwood">{children}</div> : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   WINDOW FRAME — moldura estilo editor (macOS chrome) do mockup
   --------------------------------------------------------------------------- */
export function WindowFrame({
  title,
  tabs = [],
  activeTab = 0,
  children,
  className,
}: {
  title: string;
  tabs?: string[];
  activeTab?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-[4px] border border-stone bg-linen", className)}>
      <div className="flex items-center gap-2 border-b border-stone px-3 py-2">
        <div className="flex gap-1.5" aria-hidden="true">
          <span className="h-3 w-3 rounded-full bg-crimson/70" />
          <span className="h-3 w-3 rounded-full bg-amber/70" />
          <span className="h-3 w-3 rounded-full bg-forest/70" />
        </div>
        <span className="flex-1 text-center text-[13px] text-ash">{title}</span>
        <span className="w-[52px]" aria-hidden="true" />
      </div>
      {tabs.length > 0 ? (
        <div className="flex gap-1 overflow-x-auto border-b border-stone px-3 py-2">
          {tabs.map((tab, i) => (
            <span
              key={tab}
              className={cn(
                "whitespace-nowrap rounded-[4px] px-3 py-1.5 font-mono text-xs",
                i === activeTab ? "border-b-2 border-ink text-ink" : "text-ash",
              )}
            >
              {tab}
            </span>
          ))}
        </div>
      ) : null}
      <div className="bg-bone p-4 font-mono text-[13px] text-ink">{children}</div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   TRUST STRIP — selos/pills linen (parceiros, credenciais)
   --------------------------------------------------------------------------- */
export function TrustStrip({ logos }: { logos: { name: string; href?: string }[] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      {logos.map((logo) =>
        logo.href ? (
          <a
            key={logo.name}
            href={logo.href}
            className="inline-flex items-center justify-center rounded-full bg-linen px-6 py-3 text-sm font-medium text-ink opacity-70 transition-all hover:bg-stone hover:opacity-100"
          >
            {logo.name}
          </a>
        ) : (
          <span
            key={logo.name}
            className="inline-flex items-center justify-center rounded-full bg-linen px-6 py-3 text-sm font-medium text-ink opacity-70"
          >
            {logo.name}
          </span>
        ),
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   THEME TOGGLE — sol/lua, persistido, sync cross-tab (lib/theme.ts)
   --------------------------------------------------------------------------- */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<"light" | "dark">(() => currentTheme());

  useEffect(() => watchTheme(setTheme), []);

  return (
    <button
      type="button"
      onClick={() => setTheme(toggleTheme())}
      aria-label={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
      className={cn(
        "inline-flex items-center gap-2 rounded-[4px] border border-stone bg-bone px-3 py-1.5 font-mono text-xs text-ink transition-colors hover:bg-linen",
        className,
      )}
    >
      <span aria-hidden="true">{theme === "light" ? "🌙" : "☀️"}</span>
      {theme === "light" ? "Dark" : "Light"}
    </button>
  );
}
