import { useEffect, useState } from "react";
import { brand, contact, institution } from "@/content/landing";
import { ThemeToggle } from "@/components/ui";

const navLinks = [
  { href: "#planos", label: "Planos" },
  { href: "#prova-social", label: "Prova social" },
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#duvidas", label: "Dúvidas" },
  { href: "#contato", label: "Contato" },
];

function Brand() {
  if (brand.logoUrl) {
    return (
      <img
        src={brand.logoUrl}
        alt={brand.alt}
        width={32}
        height={32}
        className="h-8 w-auto object-contain"
      />
    );
  }

  return (
    <span className="flex items-baseline gap-2">
      <span className="font-display text-base font-medium tracking-[-0.01em]">Destak</span>
      <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-ash">Autoescola</span>
    </span>
  );
}

export function Header() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-30 border-b transition-all duration-200 ${
        scrolled
          ? "border-stone bg-parchment/95 backdrop-blur-[20px]"
          : "border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-[52px] max-w-[1300px] items-center gap-6 px-5">
        <a href="#topo" aria-label="Autoescola Destak, início" className="shrink-0">
          <Brand />
        </a>

        <nav aria-label="Navegação principal" className="mx-auto hidden items-center gap-8 lg:flex">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-ink opacity-60 transition-opacity hover:opacity-100"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-3 lg:ml-0">
          <ThemeToggle />
          <a
            href="/entrar"
            className="inline-flex items-center justify-center rounded-[4px] border border-transparent px-3 py-1.5 text-[13px] font-medium text-ink opacity-70 transition-opacity hover:opacity-100"
          >
            Entrar
          </a>
          <a
            href="#planos"
            className="inline-flex items-center justify-center rounded-[4px] border border-ink bg-ink px-4 py-2 text-[13px] font-medium text-parchment transition-colors hover:border-driftwood hover:bg-driftwood"
          >
            Quero minha CNH
          </a>
        </div>
      </div>

      <details className="border-t border-stone lg:hidden">
        <summary className="cursor-pointer list-none px-5 py-3 font-mono text-xs uppercase tracking-[0.004em] text-ash">
          Menu
        </summary>
        <nav aria-label="Navegação principal (celular)" className="flex flex-col px-5 pb-4">
          {navLinks.map((link) => (
            <a key={link.href} href={link.href} className="py-2 text-sm text-driftwood hover:text-ink">
              {link.label}
            </a>
          ))}
        </nav>
      </details>
    </header>
  );
}

function ContactLine({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <p className="text-sm text-driftwood">
      <span className="text-mist">{label}: </span>
      {value}
    </p>
  );
}

export function Footer() {
  const hasContact =
    contact.addressLine1 ?? contact.phone ?? contact.whatsapp ?? contact.email ?? contact.hours;

  return (
    <footer className="border-t border-stone bg-parchment">
      <div className="mx-auto grid max-w-[1300px] gap-12 px-5 py-16 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-4">
          <Brand />
          <p className="max-w-[30ch] text-sm text-driftwood">
            {institution.legalName
              ? `${institution.legalName}${institution.cnpj ? ` · CNPJ ${institution.cnpj}` : ""}${institution.accreditation ? ` · ${institution.accreditation}` : ""}`
              : "Autoescola Destak"}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="mb-2 text-sm font-medium text-ink">Contato</h3>
          {hasContact ? (
            <>
              <ContactLine label="Endereço" value={contact.addressLine1} />
              <ContactLine label="Complemento" value={contact.addressLine2} />
              <ContactLine label="Telefone" value={contact.phone} />
              <ContactLine label="WhatsApp" value={contact.whatsapp} />
              <ContactLine label="E-mail" value={contact.email} />
            </>
          ) : (
            <p className="text-sm text-mist">Dados de contato a definir.</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="mb-2 text-sm font-medium text-ink">Horário</h3>
          {contact.hours ? (
            <p className="text-sm text-driftwood">{contact.hours}</p>
          ) : (
            <p className="text-sm text-mist">Horário a definir.</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="mb-2 text-sm font-medium text-ink">Institucional</h3>
          <a href="/privacidade" className="font-mono text-[13px] text-ash underline-offset-4 hover:text-ink">
            Política de privacidade
          </a>
          <a href="/termos" className="font-mono text-[13px] text-ash underline-offset-4 hover:text-ink">
            Termos de uso
          </a>
        </div>
      </div>

      <div className="border-t border-stone">
        <div className="mx-auto flex max-w-[1300px] flex-wrap justify-between gap-3 px-5 py-6 text-[13px] text-ash">
          <span>© {new Date().getFullYear()} {institution.legalName ?? "Autoescola Destak"}</span>
        </div>
      </div>
    </footer>
  );
}

export function WhatsAppFab() {
  if (!contact.whatsapp) return null;

  const number = contact.whatsapp.replace(/\D/g, "");
  const text = encodeURIComponent("Olá! Vim pelo site da Autoescola Destak.");

  return (
    <a
      href={`https://wa.me/${number}?text=${text}`}
      target="_blank"
      rel="noreferrer noopener"
      aria-label="Falar com a autoescola no WhatsApp"
      className="fixed bottom-6 right-6 z-40 grid h-14 w-14 place-items-center rounded-full bg-ink text-parchment shadow-[0_14px_32px_rgba(0,0,0,0.18)] transition-colors hover:bg-driftwood"
    >
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M12.04 2a9.9 9.9 0 0 0-8.4 15.13L2 22l4.99-1.6A9.9 9.9 0 1 0 12.04 2Zm0 18.02a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-2.96.95.95-2.89-.2-.3a8.12 8.12 0 1 1 6.64 3.55Zm4.45-6.07c-.24-.12-1.44-.71-1.66-.79-.22-.08-.38-.12-.54.12-.16.24-.62.79-.76.95-.14.16-.28.18-.52.06a6.6 6.6 0 0 1-1.95-1.2 7.3 7.3 0 0 1-1.35-1.68c-.14-.24 0-.37.1-.5.11-.12.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.31-.74-1.79-.2-.47-.4-.4-.54-.41h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.69 2.58 4.1 3.62.57.25 1.02.4 1.37.51.58.18 1.1.16 1.52.1.46-.07 1.44-.59 1.64-1.16.2-.57.2-1.05.14-1.15-.06-.1-.22-.16-.46-.28Z" />
      </svg>
    </a>
  );
}
