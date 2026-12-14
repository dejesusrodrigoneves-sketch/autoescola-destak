import { formatCentsToBRL } from "@destak/shared";
import { headings, plans } from "@/content/landing";
import { Badge, Button, Card, SectionHeading } from "@/components/ui";

export function Plans() {
  return (
    <section id="planos" className="px-5 py-20">
      <div className="mx-auto flex max-w-[1300px] flex-col gap-10">
        <SectionHeading
          eyebrow="Planos"
          title={headings.plans}
          support="Valores reais vêm do painel da autoescola. Enquanto não houver plano cadastrado, esta seção avisa em vez de inventar preço."
        />

        {plans.length === 0 ? (
          <Card elevated className="p-8">
            <p className="font-display text-xl font-medium tracking-[-0.01em] text-ink">
              Planos em atualização
            </p>
            <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-driftwood">
              Nenhum plano publicado no momento. Fale com a autoescola para saber as condições
              atuais.
            </p>
            <div className="mt-5">
              <Button variant="secondary" onClick={() => (window.location.href = "#contato")}>
                Falar com a autoescola
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => (
              <Card key={plan.id} hoverable className="relative flex flex-col gap-5">
                <div className="flex items-center justify-between gap-2">
                  <Badge>{plan.category}</Badge>
                  {plan.highlight ? <Badge tone="forest" size="sm">Destaque</Badge> : null}
                </div>

                <div className="flex flex-col gap-1">
                  <h3 className="font-display text-lg font-medium leading-snug tracking-[-0.01em] text-ink">
                    {plan.name}
                  </h3>
                  <p className="text-sm text-driftwood">{plan.summary}</p>
                </div>

                <div>
                  <p className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-ink">
                    {plan.priceCents === null ? "Valor a definir" : formatCentsToBRL(plan.priceCents)}
                  </p>
                  <p className="mt-2 text-[13px] text-mist">
                    {plan.maxInstallments > 1
                      ? `Cartão em até ${plan.maxInstallments}x · taxas do meio de pagamento por conta da escola`
                      : "Pagamento à vista"}
                  </p>
                </div>

                <ul className="flex flex-col gap-2 text-sm text-driftwood">
                  {plan.includes.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span aria-hidden="true" className="mt-[2px] text-forest">
                        ✓
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-2">
                  <Button
                    variant={plan.highlight ? "primary" : "secondary"}
                    className="w-full"
                    onClick={() =>
                      (window.location.href =
                        plan.priceCents === null ? "#contato" : `/comprar/${plan.id}`)
                    }
                  >
                    {plan.priceCents === null ? "Falar com a autoescola" : "Quero este plano"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}

        <p className="text-[13px] text-mist">
          Valores definidos pela autoescola. A compra online entra na fase 4, com Asaas.
        </p>
      </div>
    </section>
  );
}
