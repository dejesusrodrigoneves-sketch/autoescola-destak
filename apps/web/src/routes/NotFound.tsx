import { Pill } from "@/components/ui";

export function NotFound() {
  return (
    <section className="mx-auto flex max-w-[720px] flex-col gap-6 px-5 py-24">
      <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">Erro 404</p>
      <h1 className="font-display text-[clamp(48px,10vw,110px)] uppercase leading-[0.85] tracking-[-0.02em]">
        Página
        <br />
        não encontrada
      </h1>
      <p className="max-w-[46ch] text-lg leading-relaxed opacity-90">
        O endereço acessado não existe neste site. Se você chegou por um link antigo, volte ao início.
      </p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Pill href="/" variant="fill">
          Ir para o início
        </Pill>
      </div>
    </section>
  );
}
