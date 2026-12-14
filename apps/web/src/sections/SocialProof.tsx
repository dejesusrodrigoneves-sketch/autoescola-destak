import { approvedPhotos, headings, testimonials } from "@/content/landing";
import { Carousel } from "@/components/Carousel";
import { Card, SectionHeading } from "@/components/ui";

function MediaBlock({ item }: { item: { imageUrl?: string; imageAlt?: string; media?: "photo" | "video" } }) {
  if (!item.imageUrl) {
    return (
      <div
        role="img"
        aria-label={item.imageAlt || "Imagem indisponível"}
        className="grid aspect-[4/3] place-items-center rounded-[4px] border border-dashed border-stone bg-linen text-center"
      >
        <span className="px-6 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
          {item.imageAlt || "Foto do aluno"}
        </span>
      </div>
    );
  }

  if (item.media === "video") {
    return (
      <div className="relative overflow-hidden rounded-[4px] bg-ink">
        <video
          src={item.imageUrl}
          controls
          preload="none"
          playsInline
          aria-label={item.imageAlt || "Vídeo do aluno"}
          className="aspect-[4/3] w-full object-cover"
        />
        <span className="absolute bottom-3 left-3 rounded-[4px] bg-parchment/90 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.004em] text-ink">
          ▶ vídeo
        </span>
      </div>
    );
  }

  return (
    <img
      src={item.imageUrl}
      alt={item.imageAlt ?? "Foto de aluno aprovado"}
      width={400}
      height={300}
      loading="lazy"
      className="aspect-[4/3] w-full rounded-[4px] object-cover"
    />
  );
}

export function SocialProof() {
  const hasTestimonials = testimonials.length > 0;
  const hasPhotos = approvedPhotos.length > 0;

  // Sem itens publicados, a seção não aparece (spec, G4).
  if (!hasTestimonials && !hasPhotos) return null;

  return (
    <section id="prova-social" className="px-5 py-20">
      <div className="mx-auto flex max-w-[1300px] flex-col gap-12">
        <SectionHeading
          eyebrow="Prova social"
          title={headings.social}
          support="Depoimentos e fotos reais de alunos, cadastrados pela autoescola. Foto ou depoimento só sai publicado com autorização de uso de imagem registrada."
        />

        {hasTestimonials ? (
          <Carousel
            label="Depoimentos"
            items={testimonials.map((item) => (
              <Card key={item.id} className="flex h-full flex-col gap-4 p-0">
                <div className="relative">
                  <MediaBlock item={item} />
                </div>
                <div className="flex flex-col gap-3 p-5">
                  {item.quote ? (
                    <blockquote className="font-serif text-lg leading-snug text-ink">
                      “{item.quote}”
                    </blockquote>
                  ) : null}
                  <p className="mt-auto font-mono text-[12px] text-ash">
                    {item.author}
                    {item.category ? ` · Cat. ${item.category}` : ""}
                  </p>
                </div>
              </Card>
            ))}
          />
        ) : null}

        {hasPhotos ? (
          <Carousel
            label="Alunos aprovados"
            items={approvedPhotos.map((item) => (
              <div key={item.id} className="flex flex-col gap-3">
                <MediaBlock item={item} />
                {item.caption ? (
                  <p className="px-1 text-[12px] text-mist">{item.caption}</p>
                ) : null}
              </div>
            ))}
          />
        ) : null}
      </div>
    </section>
  );
}
