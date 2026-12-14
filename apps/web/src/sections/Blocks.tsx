import {
  contact,
  finalCta,
  headings,
  howItWorks,
  services,
  trustStats,
} from "@/content/landing";
import { Badge, Button, Card, Divider, SectionHeading } from "@/components/ui";

export function TrustBand() {
  return (
    <section className="border-y border-stone bg-bone px-5 py-14">
      <div className="mx-auto grid max-w-[1300px] gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <div className="flex flex-col gap-4">
          <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">Faixa de confiança</p>
          <h2 className="font-display text-[clamp(26px,4vw,36px)] leading-[1.15] tracking-[-0.02em] text-ink">
            {headings.trust}
          </h2>
          <p className="max-w-[48ch] text-sm leading-relaxed text-driftwood">
            Esta faixa só publica números fornecidos pela autoescola. Enquanto não houver dado
            conferido, cada bloco fica marcado como pendente — nunca com estimativa.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-stone bg-stone">
          {trustStats.map((stat) => (
            <div key={stat.id} className="bg-bone p-6">
              <p className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-ink">
                {stat.value ?? "a definir"}
              </p>
              <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">
                {stat.label}
              </p>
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
      <div className="mx-auto flex max-w-[1300px] flex-col gap-10">
        <SectionHeading
          eyebrow="Serviços"
          title={headings.services}
          support="Serviços e categorias serão cadastrados pelo admin (Q-09). A grade abaixo é a estrutura."
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {services.map((service) => (
            <Card key={service.id} hoverable className="flex flex-col gap-3">
              <h3 className="font-display text-lg font-medium tracking-[-0.01em] text-ink">{service.title}</h3>
              <p className="text-sm leading-relaxed text-driftwood">{service.description}</p>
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
      <div className="mx-auto flex max-w-[1300px] flex-col gap-10">
        <SectionHeading eyebrow="Como funciona" title={headings.how} />

        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {howItWorks.map((step, index) => (
            <li
              key={step.id}
              className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6"
            >
              <span className="font-mono text-[28px] leading-none text-stone">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="font-display text-base font-medium tracking-[-0.01em] text-ink">{step.title}</h3>
              <p className="text-sm leading-relaxed text-driftwood">{step.description}</p>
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
      <div className="mx-auto grid max-w-[1300px] gap-10 lg:grid-cols-2 lg:items-center">
        <SectionHeading
          eyebrow="Contato"
          title={headings.contact}
          support="Os canais abaixo são preenchidos pelo admin. Enquanto estiverem vazios, aparecem como pendentes — o site não inventa telefone nem endereço."
        />

        <Card elevated className="flex flex-col gap-4">
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.label} className="flex justify-between gap-4 border-b border-stone pb-3 text-sm">
                <span className="text-ash">{item.label}</span>
                <span className={item.value ? "text-ink" : "text-mist"}>
                  {item.value ?? "a definir"}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="primary" onClick={() => (window.location.href = "#planos")}>
              Ver planos
            </Button>
            <Button variant="ghost" onClick={() => (window.location.href = "/privacidade")}>
              Privacidade
            </Button>
          </div>
        </Card>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t border-stone bg-bone px-5 py-20">
      <div className="mx-auto flex max-w-[900px] flex-col items-center gap-6 text-center">
        <Badge tone="forest">Matrículas abertas</Badge>
        <h2 className="font-display text-[clamp(32px,6vw,64px)] leading-[1.05] tracking-[-0.03em] text-ink">
          {finalCta.title}
        </h2>
        <p className="max-w-[46ch] text-sm leading-relaxed text-driftwood">{finalCta.support}</p>
        <Divider />
        <Button variant="primary" size="lg" onClick={() => (window.location.href = "#contato")}>
          {finalCta.action}
        </Button>
      </div>
    </section>
  );
}
