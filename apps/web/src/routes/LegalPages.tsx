import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { StaticPage, type StaticSection } from "./StaticPage";

type PublicSettings = Record<string, string | null>;

/**
 * Prazos de guarda aprovados pelo dono em 2026-11-19 (Q-25):
 *  - fiscais/financeiros: 5 anos (exigencia tributaria, art. 16, II, LGPD);
 *  - cadastrais/aulas: 2 anos apos o fim da relacao (art. 16, I);
 *  - logs de acesso (IP): 6 meses;
 *  - imagem/depoimento e consentimento de WhatsApp: ate revogacao;
 *  - backup do banco: retencao de 30 dias, restauracao testada.
 */
export const RETENTION = {
  fiscal: "5 anos (exigência tributária)",
  relationship: "2 anos após o fim da relação com a autoescola",
  logs: "6 meses",
  media: "até você pedir a remoção",
  backup: "30 dias",
};

const TERMS_VERSION = "2026-11-19";

function val(settings: PublicSettings | null, key: string, fallback: string): string {
  const value = settings?.[key];
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function PrivacyPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  useEffect(() => {
    void apiFetch<PublicSettings>("/public/settings").then(setSettings).catch(() => setSettings(null));
  }, []);

  const legalName = val(settings, "institution.legalName", "Autoescola Destak");
  const cnpj = val(settings, "institution.cnpj", "CNPJ a informar");
  const dpo = val(settings, "legal.dpoEmail", "contato da autoescola");

  const sections: StaticSection[] = [
    {
      heading: "Quem somos",
      paragraphs: [
        `A ${legalName} (CNPJ ${cnpj}) é a responsável pelo tratamento dos seus dados pessoais neste site, nos termos da Lei nº 13.709/2018 (LGPD).`,
      ],
    },
    {
      heading: "Quais dados coletamos",
      bullets: [
        "Nome completo, CPF, telefone com WhatsApp e e-mail — para contato, contrato e emissão de cobrança.",
        "Data de nascimento e, quando você for menor de 18 anos, dados do responsável — exigido pelo art. 14 da LGPD.",
        "Dados de pagamento são processados pelo gateway Asaas; não armazenamos número de cartão.",
        "Registro de aulas e presença — para acompanhar seu progresso na formação.",
        "Endereço IP e agente do navegador — para segurança e auditoria de acessos ao painel.",
        "Foto e depoimento, só com sua autorização de uso de imagem registrada.",
      ],
    },
    {
      heading: "Para que usamos",
      bullets: [
        "Execução do contrato de prestação de serviços de formação de condutores.",
        "Emissão de cobranças e recibos pelo gateway de pagamento.",
        "Envio de avisos por WhatsApp (pagamento confirmado, aula agendada, cancelamento) — apenas com seu consentimento, que você pode revogar a qualquer momento.",
        "Cumprimento de obrigações legais e fiscais.",
        "Segurança do site (limite de requisições, prevenção a abuso).",
      ],
    },
    {
      heading: "Base legal (art. 7º da LGPD)",
      bullets: [
        "Execução de contrato (art. 7º, V) para dados cadastrais, de aulas e de contato.",
        "Obrigação legal (art. 7º, II) para dados fiscais e financeiros.",
        "Consentimento (art. 7º, I) para envio de mensagens por WhatsApp, uso de imagem e, para menores, autorização do responsável (art. 14).",
        "Legítimo interesse (art. 7º, IX) para logs de segurança, limitados ao necessário.",
      ],
    },
    {
      heading: "Por quanto tempo guardamos (art. 15 e 16)",
      bullets: [
        `Dados fiscais e financeiros: ${RETENTION.fiscal}.`,
        `Dados cadastrais, de contato e de aulas: ${RETENTION.relationship}.`,
        `Registros de acesso (IP e data): ${RETENTION.logs}.`,
        `Foto e depoimento: ${RETENTION.media}.`,
        `Consentimentos (WhatsApp e imagem): enquanto durarem, e ficam registrados com data e hora.`,
        `Backups do banco: retidos por ${RETENTION.backup}, com restauração testada.`,
      ],
    },
    {
      heading: "Compartilhamento e transferência internacional",
      paragraphs: [
        "Compartilhamos dados apenas com os operadores necessários à operação: o gateway de pagamento (Asaas), o serviço de envio de mensagens (Evolution API) e os provedores de hospedagem e banco (Supabase, Railway, Cloudflare), todos com contratos de processamento de dados e instruções documentadas (art. 39 e 42 da LGPD). Não vendemos dados.",
        "Parte desses provedores pode armazenar dados fora do Brasil; nesse caso a transferência só ocorre com as garantias exigidas pelo art. 33 da LGPD (cláusulas contratuais,certification ou consentimento específico).",
      ],
    },
    {
      heading: "Seus direitos (art. 18) e prazo de resposta",
      paragraphs: [
        "Você pode pedir, a qualquer momento e gratuitamente: confirmação de tratamento, acesso, correção, anonimização, bloqueio, eliminação, portabilidade, revogação de consentimento e informação sobre com quem compartilhamos.",
        `Respondemos em até 15 dias, conforme art. 19 da LGPD, pelo canal abaixo. Não usamos seus dados para decisões automatizadas (art. 20).`,
        `Canal do encarregado pela proteção de dados (art. 41): ${dpo}.`,
      ],
    },
    {
      heading: "Menores de 18 anos (art. 14)",
      paragraphs: [
        "Alunos menores de 18 anos só têm dados tratados com o consentimento específico de pelo menos um dos pais ou do responsável legal, registrado no cadastro. O responsável pode exercer os mesmos direitos do titular pelo mesmo canal.",
      ],
    },
    {
      heading: "Cookies",
      paragraphs: [
        "Este site usa apenas o cookie de sessão, necessário para manter você logado. Não usamos cookies de propaganda, analytics ou rastreamento de terceiros.",
      ],
    },
    {
      heading: "Segurança",
      paragraphs: [
        "O site usa HTTPS, senhas são guardadas com hash (nunca em texto), e o acesso direto ao banco pelo navegador é bloqueado por RLS. Dados de cartão nunca passam pelos nossos servidores — o pagamento acontece na página segura do Asaas. Em caso de incidente de segurança que afete seus dados, comunicaremos a ANPD e os titulares afetados no prazo definido pela autoridade (art. 48).",
      ],
    },
  ];

  return (
    <StaticPage
      title="Política de privacidade"
      intro={`Como a ${legalName} trata seus dados pessoais, conforme a Lei nº 13.709/2018 (LGPD). Versão dos termos: ${TERMS_VERSION}.`}
      sections={sections}
    />
  );
}

export function TermsPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  useEffect(() => {
    void apiFetch<PublicSettings>("/public/settings").then(setSettings).catch(() => setSettings(null));
  }, []);

  const legalName = val(settings, "institution.legalName", "Autoescola Destak");
  const cnpj = val(settings, "institution.cnpj", "CNPJ a informar");
  const foro = val(settings, "legal.foroCity", "a comarca da sede da autoescola");

  const sections: StaticSection[] = [
    {
      heading: "Objeto",
      paragraphs: [
        `Estes termos regulam o uso do site da ${legalName} (CNPJ ${cnpj}) e a contratação dos serviços de formação de condutores nele anunciados. Versão ${TERMS_VERSION}.`,
      ],
    },
    {
      heading: "Contratação e pagamento",
      bullets: [
        "O preço exibido é o valor líquido definido pela autoescola; as taxas do meio de pagamento são absorvidas por ela.",
        "Pagamentos online são processados pelo Asaas (Pix, boleto ou cartão na página segura do gateway). Ao contratar, você declara que leu e aceitou estes termos e a política de privacidade.",
        "Também é possível pagar no balcão da autoescola; nesse caso a autoescola registra a cobrança no sistema.",
      ],
    },
    {
      heading: "Cancelamento e reembolso",
      paragraphs: [
        "Compras feitas pela internet têm direito de arrependimento de 7 dias corridos (CDC, art. 49), com reembolso integral do valor pago.",
        "Após 7 dias, o cancelamento pode ter retenção de 10% sobre o valor pago, conforme política da autoescola.",
        "O estorno é processado pelo gateway e pode levar alguns dias úteis para aparecer na fatura.",
      ],
    },
    {
      heading: "Aulas",
      bullets: [
        "As aulas são agendadas pela autoescola e o aluno acompanha pelo painel.",
        "Faltas contam no pacote contratado; reagendamento depende de disponibilidade da agenda.",
      ],
    },
    {
      heading: "Responsabilidades",
      paragraphs: [
        "A autoescola se compromete a prestar o serviço contratado com instrutores habilitados. O aluno se compromete a comparecer às aulas agendadas e a seguir as orientações de segurança.",
      ],
    },
    {
      heading: "Foro",
      paragraphs: [
        `Fica eleito o foro da comarca de ${foro} para dirimir controvérsias, com renúncia a outro. Legislação aplicável: brasileira, especialmente CDC e LGPD.`,
      ],
    },
  ];

  return (
    <StaticPage
      title="Termos de uso"
      intro={`Condições de uso do site e de contratação dos serviços da ${legalName}, incluindo a política de cancelamento e reembolso. Versão ${TERMS_VERSION}.`}
      sections={sections}
    />
  );
}
