import { brand, contact, institution } from "@/content/landing";
import { Pill } from "@/components/ui";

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
        width={44}
        height={44}
        className="h-11 w-auto object-contain"
      />
    );
  }

  return (
    <span className="flex flex-col leading-none">
      <span className="font-display text-2xl uppercase tracking-[0.16em]">Destak</span>
      <span className="mt-1 text-[9px] uppercase tracking-[0.32em] opacity-70">Autoescola</span>
    </span>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-dotted border-gold/40 bg-clove">
      <div className="mx-auto flex max-w-[1440px] items-center gap-6 px-5 py-4">
        <a href="#topo" aria-label="Autoescola Destak, início">
          <Brand />
        </a>

        <nav aria-label="Navegação principal" className="ml-4 hidden items-center gap-1 lg:flex">
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-full px-3 py-2 text-[13px] uppercase tracking-[0.08em] opacity-85 hover:bg-gold/10 hover:opacity-100"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Pill href="/entrar" className="hidden sm:inline-flex">
            Área de login
          </Pill>
          <Pill href="/entrar" className="sm:hidden">
            Entrar
          </Pill>
          <Pill href="#planos" variant="fill">
            Quero minha CNH
          </Pill>
        </div>
      </div>

      <details className="border-t border-dotted border-gold/30 lg:hidden">
        <summary className="cursor-pointer list-none px-5 py-3 text-[12px] uppercase tracking-[0.14em]">
          Menu
        </summary>
        <nav aria-label="Navegação principal (celular)" className="flex flex-col px-5 pb-4">
          {navLinks.map((link) => (
            <a key={link.href} href={link.href} className="py-2 text-sm uppercase tracking-[0.08em]">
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
    <p className="text-sm opacity-90">
      <span className="opacity-70">{label}: </span>
      {value}
    </p>
  );
}

export function Footer() {
  const hasContact =
    contact.addressLine1 ?? contact.phone ?? contact.whatsapp ?? contact.email ?? contact.hours;

  return (
    <footer className="border-t border-dotted border-gold/40 bg-clove">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-4">
          <Brand />
          <p className="max-w-[30ch] text-sm opacity-80">
            {institution.legalName
              ? `${institution.legalName}${institution.cnpj ? ` · CNPJ ${institution.cnpj}` : ""}${institution.accreditation ? ` · ${institution.accreditation}` : ""}`
              : "Autoescola Destak"}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-[11px] uppercase tracking-[0.16em] opacity-65">Contato</h3>
          {hasContact ? (
            <>
              <ContactLine label="Endereço" value={contact.addressLine1} />
              <ContactLine label="Complemento" value={contact.addressLine2} />
              <ContactLine label="Telefone" value={contact.phone} />
              <ContactLine label="WhatsApp" value={contact.whatsapp} />
              <ContactLine label="E-mail" value={contact.email} />
            </>
          ) : (
            <p className="text-sm opacity-70">Dados de contato a definir.</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-[11px] uppercase tracking-[0.16em] opacity-65">Horário</h3>
          {contact.hours ? (
            <p className="text-sm opacity-90">{contact.hours}</p>
          ) : (
            <p className="text-sm opacity-70">Horário a definir.</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-[11px] uppercase tracking-[0.16em] opacity-65">Institucional</h3>
          <a href="/privacidade" className="text-sm underline-offset-4 hover:underline">
            Política de privacidade
          </a>
          <a href="/termos" className="text-sm underline-offset-4 hover:underline">
            Termos de uso
          </a>
        </div>
      </div>

      <div className="border-t border-dotted border-gold/25">
        <div className="mx-auto flex max-w-[1440px] flex-wrap justify-between gap-3 px-5 py-6 text-[12px] opacity-65">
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
      className="fixed bottom-6 right-6 z-40 grid h-14 w-14 place-items-center rounded-full bg-gold text-clove shadow-none hover:bg-gold/90"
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
