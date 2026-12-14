import type { ReactNode } from "react";
import { Button } from "@/components/ui";

export type StaticSection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
};

export type StaticPageProps = {
  title: string;
  intro: string;
  sections: StaticSection[];
  children?: ReactNode;
};

export function StaticPage({ title, intro, sections, children }: StaticPageProps) {
  return (
    <article className="mx-auto flex max-w-[820px] flex-col gap-6 px-5 py-20">
      <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">Documento legal</p>
      <h1 className="font-display text-[clamp(32px,6vw,56px)] leading-[1.05] tracking-[-0.03em] text-ink">
        {title}
      </h1>
      <p className="font-serif text-base leading-relaxed text-driftwood">{intro}</p>

      {sections.map((section) => (
        <section key={section.heading} className="flex flex-col gap-3">
          <h2 className="font-display text-xl font-medium leading-snug tracking-[-0.01em] text-ink">{section.heading}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph} className="font-serif text-[15px] leading-relaxed text-driftwood">
              {paragraph}
            </p>
          ))}
          {section.bullets && section.bullets.length > 0 ? (
            <ul className="flex flex-col gap-2 font-serif text-[15px] leading-relaxed text-driftwood">
              {section.bullets.map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden="true" className="text-ember">
                    —
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      {children}

      <div className="pt-2">
        <Button variant="secondary" onClick={() => (window.location.href = "/")}>
          Voltar ao início
        </Button>
      </div>
    </article>
  );
}
