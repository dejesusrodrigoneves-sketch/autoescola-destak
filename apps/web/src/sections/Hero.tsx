import { hero } from "@/content/landing";
import { Pill } from "@/components/ui";

export function Hero() {
  return (
    <section id="topo" className="relative overflow-hidden px-5 pb-16 pt-14 sm:pt-20">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(90deg, currentColor 0 26px, transparent 26px 74px)",
          backgroundSize: "100% 2px",
          backgroundRepeat: "repeat-y",
          backgroundPosition: "0 40%",
          color: "var(--color-gold)",
        }}
      />

      <div className="relative mx-auto flex max-w-[1440px] flex-col gap-8">
        <p className="flex items-center gap-3 text-[11px] uppercase tracking-[0.16em] opacity-85">
          <span className="h-[7px] w-[7px] rounded-full bg-gold" aria-hidden="true" />
          {hero.eyebrow}
        </p>

        <h1 className="font-display text-[clamp(56px,12vw,144px)] uppercase leading-[0.82] tracking-[-0.02em]">
          <span className="block">{hero.titleLine1}</span>
          <span className="block text-transparent [-webkit-text-stroke:2px_var(--color-gold)]">
            {hero.titleLine2}
          </span>
        </h1>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)] lg:items-end">
          <div className="flex flex-col gap-6">
            <p className="max-w-[52ch] text-lg leading-relaxed opacity-95">{hero.support}</p>

            <div className="flex flex-wrap gap-3">
              <Pill href="#planos" variant="fill" size="lg">
                {hero.primaryCta}
              </Pill>
              <Pill href="#planos" size="lg">
                {hero.secondaryCta}
              </Pill>
            </div>

            <p className="text-[13px] opacity-80">{hero.microLine}</p>
          </div>

          <div className="overflow-hidden rounded-[6px] bg-spice">
            {hero.image ? (
              <img
                src={hero.image}
                alt={hero.imageAlt ?? "Foto da autoescola"}
                width={640}
                height={480}
                loading="eager"
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="grid aspect-[4/3] place-items-center p-6 text-center">
                <p className="text-sm leading-relaxed opacity-80">
                  Foto do topo ainda não enviada. O admin envia em{" "}
                  <b>Site → Textos da página → hero.image</b>.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
