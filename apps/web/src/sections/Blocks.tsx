import {
  contact,
  finalCta,
  headings,
  howItWorks,
  services,
  trustStats,
} from "@/content/landing";
import { Card, Divider, Pill, SectionHeading } from "@/components/ui";

export function TrustBand() {
  return (
    <section className="border-y border-dotted border-gold/40 bg-clove px-5 py-14">
      <div className="mx-auto grid max-w-[1440px] gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <div className="flex flex-col gap-4">
          <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">Faixa de confiança</p>
          <h2 className="font-display text-4xl uppercase leading-[0.92]">
            {headings.trust}
          </h2>
          <p className="max-w-[48ch] text-base leading-relaxed opacity-90">
            Esta faixa só publica números fornecidos pela autoescola. Enquanto não houver dado
            conferido, cada bloco fica marcado como pendente — nunca com estimativa.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[6px] bg-cardamom">
          {trustStats.map((stat) => (
            <div key={stat.id} className="bg-clove p-6">
              <p className="font-display text-3xl leading-none">
                {stat.value ?? "a definir"}
              </p>
              <p className="mt-2 text-[11px] uppercase tracking-[0.1em] opacity-70">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Services() {
  return (
    <section className="px-5 py-20">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-10">
        <SectionHeading
          eyebrow="Serviços"
          title={headings.services}
          support="Serviços e categorias serão cadastrados pelo admin (Q-09). A grade abaixo é a estrutura."
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {services.map((service) => (
            <Card key={service.id} className="flex flex-col gap-3">
              <h3 className="font-display text-2xl uppercase leading-tight">{service.title}</h3>
              <p className="text-sm leading-relaxed opacity-85">{service.description}</p>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HowItWorks() {
  return (
    <section id="como-funciona" className="px-5 py-20">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-10">
        <SectionHeading eyebrow="Como funciona" title={headings.how} />

        <ol className="grid gap-px overflow-hidden rounded-[6px] bg-cardamom sm:grid-cols-2 lg:grid-cols-4">
          {howItWorks.map((step, index) => (
            <li key={step.id} className="flex flex-col gap-3 bg-rust p-7">
              <span className="font-display text-5xl leading-none opacity-30">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="font-display text-2xl uppercase leading-tight">{step.title}</h3>
              <p className="text-sm leading-relaxed opacity-85">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Contact() {
  const items = [
    { label: "WhatsApp", value: contact.whatsapp },
    { label: "Telefone", value: contact.phone },
    { label: "E-mail", value: contact.email },
    { label: "Endereço", value: contact.addressLine1 },
    { label: "Horário", value: contact.hours },
  ];

  return (
    <section id="contato" className="px-5 py-20">
      <div className="mx-auto grid max-w-[1440px] gap-10 lg:grid-cols-2 lg:items-center">
        <SectionHeading
          eyebrow="Contato"
          title={headings.contact}
          support="Os canais abaixo são preenchidos pelo admin. Enquanto estiverem vazios, aparecem como pendentes — o site não inventa telefone nem endereço."
        />

        <Card deep className="flex flex-col gap-4">
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.label} className="flex justify-between gap-4 border-b border-dotted border-gold/20 pb-3 text-sm">
                <span className="opacity-70">{item.label}</span>
                <span className={item.value ? "opacity-95" : "opacity-50"}>
                  {item.value ?? "a definir"}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-3 pt-2">
            <Pill href="#planos" variant="fill">
              Ver planos
            </Pill>
            <Pill href="/privacidade">Privacidade</Pill>
          </div>
        </Card>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t border-dotted border-gold/40 bg-clove px-5 py-20">
      <div className="mx-auto flex max-w-[900px] flex-col items-center gap-6 text-center">
        <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">Matrículas</p>
        <h2 className="font-display text-[clamp(40px,8vw,120px)] uppercase leading-[0.85] tracking-[-0.02em]">
          {finalCta.title}
        </h2>
        <p className="max-w-[46ch] text-base leading-relaxed opacity-90">{finalCta.support}</p>
        <Divider />
        <Pill href="#contato" variant="fill" size="lg">
          {finalCta.action}
        </Pill>
      </div>
    </section>
  );
}
