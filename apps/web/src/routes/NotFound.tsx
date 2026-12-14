import { Button } from "@/components/ui";

export function NotFound() {
  return (
    <section className="mx-auto flex max-w-[720px] flex-col gap-6 px-5 py-24">
      <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">Erro 404</p>
      <h1 className="font-display text-[clamp(40px,8vw,88px)] leading-[1.02] tracking-[-0.03em] text-ink">
        Página
        <br />
        não encontrada
      </h1>
      <p className="max-w-[46ch] text-base leading-relaxed text-driftwood">
        O endereço acessado não existe neste site. Se você chegou por um link antigo, volte ao início.
      </p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Button variant="primary" size="lg" onClick={() => (window.location.href = "/")}>
          Ir para o início
        </Button>
      </div>
    </section>
  );
}
