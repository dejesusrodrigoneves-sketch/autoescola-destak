import { hero } from "@/content/landing";
import { Button } from "@/components/ui";

export function Hero() {
  return (
    <section id="topo" className="relative overflow-hidden px-5 pb-16 pt-14 sm:pt-20">
      <div className="relative mx-auto flex max-w-[1300px] flex-col gap-8">
        <p className="flex items-center gap-3 font-mono text-xs uppercase tracking-[0.004em] text-ash">
          <span className="h-[7px] w-[7px] rounded-full bg-ember" aria-hidden="true" />
          {hero.eyebrow}
        </p>

        <h1 className="font-display text-[clamp(44px,9vw,96px)] leading-[1.02] tracking-[-0.03em] text-ink">
          <span className="block">{hero.titleLine1}</span>
          <span className="block text-transparent [-webkit-text-stroke:1px_var(--color-ink)]">
            {hero.titleLine2}
          </span>
        </h1>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)] lg:items-end">
          <div className="flex flex-col gap-6">
            <p className="max-w-[52ch] text-base leading-relaxed text-driftwood">{hero.support}</p>

            <div className="flex flex-wrap gap-3">
              <Button variant="primary" size="lg" onClick={() => (window.location.href = "#planos")}>
                {hero.primaryCta}
              </Button>
              <Button variant="secondary" size="lg" onClick={() => (window.location.href = "#planos")}>
                {hero.secondaryCta} →
              </Button>
            </div>

            <p className="text-[13px] text-mist">{hero.microLine}</p>
          </div>

          <div className="overflow-hidden rounded-[4px] border border-stone bg-bone shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.08)]">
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
                <p className="text-sm leading-relaxed text-mist">
                  Foto do topo ainda não enviada. O admin envia em{" "}
                  <b className="font-medium text-driftwood">Site → Textos da página → hero.image</b>.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
