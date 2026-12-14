import { faq, headings } from "@/content/landing";
import { SectionHeading } from "@/components/ui";

export function Faq() {
  return (
    <section id="duvidas" className="px-5 py-20">
      <div className="mx-auto grid max-w-[1300px] gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <SectionHeading
          eyebrow="Dúvidas"
          title={headings.faq}
          support="As perguntas reais substituem esta lista na fase 2, quando o conteúdo vem do painel."
        />

        <div className="flex flex-col border-t border-stone">
          {faq.map((item) => (
            <details key={item.id} className="group border-b border-stone">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 font-display text-base font-medium tracking-[-0.01em] text-ink">
                {item.question}
                <span aria-hidden="true" className="text-lg text-ash transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="max-w-[62ch] pb-6 text-sm leading-relaxed text-driftwood">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
