import type { ReactNode } from "react";
import { Pill } from "@/components/ui";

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
      <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">Documento legal</p>
      <h1 className="font-display text-[clamp(40px,8vw,88px)] uppercase leading-[0.88] tracking-[-0.02em]">
        {title}
      </h1>
      <p className="text-lg leading-relaxed opacity-90">{intro}</p>

      {sections.map((section) => (
        <section key={section.heading} className="flex flex-col gap-3">
          <h2 className="font-display text-2xl uppercase leading-tight">{section.heading}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph} className="text-base leading-relaxed opacity-90">
              {paragraph}
            </p>
          ))}
          {section.bullets && section.bullets.length > 0 ? (
            <ul className="flex flex-col gap-2 text-base leading-relaxed">
              {section.bullets.map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden="true" className="text-gold">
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
        <Pill href="/">Voltar ao início</Pill>
      </div>
    </article>
  );
}
