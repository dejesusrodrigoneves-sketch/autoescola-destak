/**
 * Conteudo da landing. Toda entrada vem da API (blocos de texto, planos,
 * carrosseis e configuracoes) aplicada por `applyContent` antes do primeiro
 * render. Aqui ficam apenas os valores padrao de estrutura (titulos fixos,
 * secoes que nao mudam).
 */

export const exampleMode = false;

export type PlanContent = {
  id: string;
  name: string;
  category: string;
  summary: string;
  priceCents: number | null;
  maxInstallments: number;
  includes: string[];
  highlight: boolean;
};

export type TestimonialContent = {
  id: string;
  author: string;
  category: string;
  quote: string;
  media: "photo" | "video";
  imageUrl?: string;
  imageAlt?: string;
};

export type PhotoContent = {
  id: string;
  caption: string;
  imageUrl?: string;
  imageAlt?: string;
  media?: "photo" | "video";
};

export type FaqItemContent = {
  id: string;
  question: string;
  answer: string;
};

export type RouteMeta = {
  title: string;
  description: string;
  noindex?: boolean;
};

export const contact = {
  whatsapp: null as string | null,
  phone: null as string | null,
  email: null as string | null,
  addressLine1: null as string | null,
  addressLine2: null as string | null,
  hours: null as string | null,
  instagram: null as string | null,
};

export const institution = {
  legalName: null as string | null,
  cnpj: null as string | null,
  accreditation: null as string | null,
};

export const hero = {
  eyebrow: "Autoescola Destak",
  titleLine1: "Sua CNH",
  titleLine2: "começa aqui",
  support: "",
  primaryCta: "Quero minha CNH",
  secondaryCta: "Ver planos",
  microLine: "",
  image: null as string | null,
  imageAlt: null as string | null,
};

export const brand = {
  logoUrl: null as string | null,
  alt: "Autoescola Destak",
};

export const trustStats: { id: string; label: string; value: string | null }[] = [];

export const services: { id: string; title: string; description: string }[] = [];

export const howItWorks: { id: string; title: string; description: string }[] = [];

/**
 * Planos de exemplo removidos: a lista sempre vem de GET /public/plans.
 * Lista vazia = a UI mostra o estado vazio ("planos em atualização").
 */
export const plans: PlanContent[] = [];

export const testimonials: TestimonialContent[] = [];

export const approvedPhotos: PhotoContent[] = [];

export const faq: FaqItemContent[] = [];

export const finalCta = {
  title: "Pronto para começar?",
  support: "",
  action: "Quero minha CNH",
};

export const headings = {
  trust: "Números da escola",
  services: "O que a escola oferece",
  how: "Do primeiro contato à CNH",
  plans: "Planos e valores",
  social: "Depoimentos e aprovações",
  faq: "Perguntas frequentes",
  contact: "Fale com a autoescola",
};

export type ApiPlan = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  priceCents: number;
  maxInstallments: number;
  includes: string[];
  highlight: boolean;
};

export type LandingContentPayload = {
  text: Record<string, string>;
  /** `null` = API indisponível (mantém o padrão); `[]` = API respondeu vazio. */
  plans: ApiPlan[] | null;
  /** `null` = API indisponível (lista vazia de padrão). */
  carousels:
    | {
        testimonials: TestimonialContent[];
        photos: PhotoContent[];
      }
    | null;
  /** Configurações públicas (contato, institucionais, legais). */
  settings?: Record<string, string | null> | null;
};

/**
 * Aplica o conteudo vindo da API sobre os valores padrao deste modulo.
 *
 * Mutacao deliberada e feita ANTES de qualquer render (no build, no prerender
 * e no bootstrap do cliente), para as secoes lerem os valores atualizados sem
 * precisar de contexto React em cada componente.
 */
export function applyContent(payload: LandingContentPayload | null): void {
  if (!payload) return;

  const text = payload.text ?? {};

  const pick = (key: string, fallback: string): string => {
    const value = text[key];
    return typeof value === "string" && value.trim().length > 0 ? value : fallback;
  };

  hero.eyebrow = pick("hero.eyebrow", hero.eyebrow);
  hero.titleLine1 = pick("hero.titleLine1", hero.titleLine1);
  hero.titleLine2 = pick("hero.titleLine2", hero.titleLine2);
  hero.support = pick("hero.support", hero.support);
  hero.primaryCta = pick("hero.primaryCta", hero.primaryCta);
  hero.secondaryCta = pick("hero.secondaryCta", hero.secondaryCta);
  hero.microLine = pick("hero.microLine", hero.microLine);

  const heroImage = pick("hero.image", "");
  hero.image = heroImage || null;
  const heroAlt = pick("hero.imageAlt", "");
  hero.imageAlt = heroAlt || null;

  const logoUrl = pick("logo.url", "");
  brand.logoUrl = logoUrl || null;
  brand.alt = pick("logo.alt", brand.alt);

  // Listas numeradas: cada item so entra se tiver conteudo.
  const readList = (prefix: string, count: number, fields: string[]) => {
    const items: Record<string, string>[] = [];
    for (let i = 1; i <= count; i += 1) {
      const entry: Record<string, string> = { id: `${prefix}-${i}` };
      let hasContent = false;
      for (const field of fields) {
        const value = pick(`${prefix}.${i}.${field}`, "");
        entry[field] = value;
        if (value) hasContent = true;
      }
      if (hasContent) items.push(entry);
    }
    return items;
  };

  trustStats.splice(
    0,
    trustStats.length,
    ...readList("trust", 4, ["value", "label"]).map((item) => ({
      id: item.id as string,
      label: item.label as string,
      value: (item.value as string) || null,
    })),
  );

  services.splice(
    0,
    services.length,
    ...readList("services", 6, ["title", "description"]).map((item) => ({
      id: item.id as string,
      title: item.title as string,
      description: item.description as string,
    })),
  );

  howItWorks.splice(
    0,
    howItWorks.length,
    ...readList("how", 4, ["title", "description"]).map((item) => ({
      id: item.id as string,
      title: item.title as string,
      description: item.description as string,
    })),
  );

  faq.splice(
    0,
    faq.length,
    ...readList("faq", 6, ["question", "answer"]).map((item) => ({
      id: item.id as string,
      question: item.question as string,
      answer: item.answer as string,
    })),
  );

  headings.trust = pick("trust.heading", headings.trust);
  headings.services = pick("services.heading", headings.services);
  headings.how = pick("how.heading", headings.how);
  headings.plans = pick("plans.heading", headings.plans);
  headings.social = pick("social.heading", headings.social);
  headings.faq = pick("faq.heading", headings.faq);
  headings.contact = pick("contact.heading", headings.contact);

  finalCta.title = pick("final.title", finalCta.title);
  finalCta.support = pick("final.support", finalCta.support);
  finalCta.action = pick("final.action", finalCta.action);

  if (payload.plans) {
    plans.splice(
      0,
      plans.length,
      ...payload.plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        category: plan.category,
        summary: plan.description ?? "",
        priceCents: plan.priceCents,
        maxInstallments: plan.maxInstallments,
        includes: plan.includes,
        highlight: plan.highlight,
      })),
    );
  }

  if (payload.carousels) {
    testimonials.splice(0, testimonials.length, ...payload.carousels.testimonials);
    approvedPhotos.splice(0, approvedPhotos.length, ...payload.carousels.photos);
  }

  // Configuracoes publicas: contato, institucional e legal.
  if (payload.settings) {
    const settings = payload.settings;
    const set = (key: string) => {
      const value = settings[key];
      return typeof value === "string" && value.trim() ? value : null;
    };

    contact.whatsapp = set("contact.whatsapp");
    contact.phone = set("contact.phone");
    contact.email = set("contact.email");
    contact.addressLine1 = set("contact.addressLine1");
    contact.addressLine2 = set("contact.addressLine2");
    contact.hours = set("contact.hours");
    contact.instagram = set("social.instagram");

    institution.legalName = set("institution.legalName");
    institution.cnpj = set("institution.cnpj");
    institution.accreditation = set("institution.accreditation");
  }
}

export const seo: Record<string, RouteMeta> = {
  "/": {
    title: "Autoescola Destak",
    description:
      "Site da Autoescola Destak. Conteúdo em preparação: textos, valores e imagens aguardam aprovação.",
  },
  "/privacidade": {
    title: "Política de privacidade · Autoescola Destak",
    description: "Como a Autoescola Destak trata dados pessoais.",
  },
  "/termos": {
    title: "Termos de uso · Autoescola Destak",
    description: "Termos de uso do site da Autoescola Destak.",
  },
  "/404": {
    title: "Página não encontrada · Autoescola Destak",
    description: "A página procurada não existe.",
  },
  "/entrar": {
    title: "Entrar · Autoescola Destak",
    description: "Área do aluno e da autoescola.",
    noindex: true,
  },
  "/primeiro-acesso": {
    title: "Definir senha · Autoescola Destak",
    description: "Definição da senha de primeiro acesso.",
    noindex: true,
  },
  "/comprar": {
    title: "Checkout · Autoescola Destak",
    description: "Fechamento da matrícula.",
    noindex: true,
  },
  "/pagamento": {
    title: "Pagamento · Autoescola Destak",
    description: "Acompanhamento do pagamento.",
    noindex: true,
  },
  "/aluno": {
    title: "Área do aluno · Autoescola Destak",
    description: "Aulas e pagamentos do aluno.",
    noindex: true,
  },
  "/admin": {
    title: "Painel · Autoescola Destak",
    description: "Painel administrativo da autoescola.",
    noindex: true,
  },
  "/instrutor": {
    title: "Área do instrutor · Autoescola Destak",
    description: "Aulas e análises do instrutor.",
    noindex: true,
  },
  "/admin/planos": {
    title: "Planos · Autoescola Destak",
    description: "Gestão de planos e valores.",
    noindex: true,
  },
  "/admin/conteudo": {
    title: "Conteúdo do site · Autoescola Destak",
    description: "Edição do conteúdo do site.",
    noindex: true,
  },
  "/admin/alunos": {
    title: "Alunos · Autoescola Destak",
    description: "Cadastro de alunos e matrículas.",
    noindex: true,
  },
  "/admin/aulas": {
    title: "Aulas · Autoescola Destak",
    description: "Agenda e presença das aulas.",
    noindex: true,
  },
  "/admin/instrutores": {
    title: "Instrutores · Autoescola Destak",
    description: "Cadastro de instrutores.",
    noindex: true,
  },
  "/admin/cobrancas": {
    title: "Cobranças · Autoescola Destak",
    description: "Gestão de cobranças.",
    noindex: true,
  },
  "/admin/notificacoes": {
    title: "Notificações · Autoescola Destak",
    description: "Envios de WhatsApp e status da Evolution API.",
    noindex: true,
  },
  "/admin/prova-social": {
    title: "Prova social · Autoescola Destak",
    description: "Fotos, vídeos e depoimentos da landing.",
    noindex: true,
  },
  "/admin/alunos/:id": {
    title: "Ficha do aluno · Autoescola Destak",
    description: "Dados, aulas e progresso do aluno.",
    noindex: true,
  },
  "/admin/configuracoes": {
    title: "Contato e WhatsApp · Autoescola Destak",
    description: "Configurações de contato e avisos automáticos.",
    noindex: true,
  },
};

export const PUBLIC_ROUTES = ["/", "/privacidade", "/termos"] as const;
