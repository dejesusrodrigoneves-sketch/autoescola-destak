import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type AreaShellProps = {
  title: string;
  subtitle: string;
  children: ReactNode;
};

const roleLabel: Record<string, string> = {
  ADMIN: "Administrador",
  INSTRUCTOR: "Instrutor",
  STUDENT: "Aluno",
};

type NavItem = { href: string; label: string; icon: string; badge?: number };
type NavGroup = { label: string; items: NavItem[] };

const COLLAPSE_KEY = "destak.admin.sidebar.collapsed";

/** Grupos do painel. Visiveis somente para ADMIN (rota e dados tambem sao so-ADMIN). */
const navGroups: NavGroup[] = [
  {
    label: "Geral",
    items: [{ href: "/admin", label: "Início", icon: "🏠" }],
  },
  {
    label: "Site público",
    items: [
      { href: "/admin/conteudo", label: "Textos da página", icon: "📝" },
      { href: "/admin/planos", label: "Planos e preços", icon: "💳" },
      { href: "/admin/prova-social", label: "Prova social", icon: "📸" },
      { href: "/admin/configuracoes", label: "Contato e WhatsApp", icon: "⚙️" },
    ],
  },
  {
    label: "Alunos",
    items: [
      { href: "/admin/alunos", label: "Alunos", icon: "👥" },
      { href: "/admin/instrutores", label: "Instrutores", icon: "🪪" },
    ],
  },
  {
    label: "Operação",
    items: [
      { href: "/admin/aulas", label: "Aulas", icon: "📅" },
      { href: "/admin/cobrancas", label: "Pagamentos", icon: "💰" },
      { href: "/admin/notificacoes", label: "Avisos", icon: "🔔" },
      { href: "/admin/acessos", label: "Acessos e senhas", icon: "🔑" },
    ],
  },
];

type Overview = {
  studentsAwaitingAccess: number;
  overdueCount: number;
};

function activeMatch(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname.startsWith(href);
}

function SidebarContent({
  collapsed,
  badges,
  onToggleCollapse,
}: {
  collapsed: boolean;
  badges: { alunos: number; pagamentos: number };
  onToggleCollapse: () => void;
}) {
  const location = useLocation();

  return (
    <>
      <button
        type="button"
        onClick={onToggleCollapse}
        className={`grid h-8 w-8 place-items-center self-end rounded-full border border-cardamom text-sm text-gold hover:bg-gold/10 ${
          collapsed ? "self-center" : ""
        }`}
        aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
        title={collapsed ? "Expandir menu" : "Recolher menu"}
      >
        ☰
      </button>

      <div className={`flex items-center gap-2.5 px-2 pb-3 ${collapsed ? "justify-center px-0" : ""}`}>
        <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-gold font-display text-sm font-bold text-clove">
          D
        </span>
        {!collapsed ? (
          <span className="leading-none">
            <b className="block font-display text-[15px] uppercase tracking-[0.14em]">Destak</b>
            <small className="mt-0.5 block text-[8px] uppercase tracking-[0.3em] opacity-60">
              Painel
            </small>
          </span>
        ) : null}
      </div>

      {navGroups.map((group) => (
        <div key={group.label} className="mt-3 flex flex-col gap-1">
          {!collapsed ? (
            <span className="px-3 text-[9px] uppercase tracking-[0.18em] opacity-45">
              {group.label}
            </span>
          ) : null}
          {group.items.map((item) => {
            const active = activeMatch(location.pathname, item.href);
            const badge =
              item.href === "/admin/alunos"
                ? badges.alunos
                : item.href === "/admin/cobrancas"
                  ? badges.pagamentos
                  : 0;

            return (
              <Link
                key={item.href}
                to={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={[
                  "relative flex items-center gap-2.5 rounded-full px-3 py-2 text-[13px]",
                  collapsed ? "justify-center px-0" : "",
                  active
                    ? "bg-gold font-semibold text-clove"
                    : "opacity-85 hover:bg-gold/10 hover:opacity-100",
                ].join(" ")}
              >
                <span aria-hidden="true" className="w-[18px] text-center text-[13px]">
                  {item.icon}
                </span>
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
                {!collapsed && badge > 0 ? (
                  <b className="ml-auto rounded-full bg-chili px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {badge}
                  </b>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

export function AreaShell({ title, subtitle, children }: AreaShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isAdmin = user?.role === "ADMIN";

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [badges, setBadges] = useState({ alunos: 0, pagamentos: 0 });

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // localStorage indisponivel: so muda em memoria
      }
      return next;
    });
  }, []);

  // fecha a gaveta ao trocar de rota
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // badges de pendencia (alunos aguardando, cobrancas vencidas)
  useEffect(() => {
    if (!isAdmin) return;

    void apiFetch<Overview>("/admin/overview")
      .then((data) =>
        setBadges({ alunos: data.studentsAwaitingAccess, pagamentos: data.overdueCount }),
      )
      .catch(() => undefined);
  }, [isAdmin, location.pathname]);

  async function handleLogout() {
    await logout();
    navigate("/", { replace: true });
  }

  if (!isAdmin) {
    // aluno e instrutor: layout centralizado atual, sem menu
    return (
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 px-5 py-10">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-dotted border-gold/40 pb-6">
          <div className="flex flex-col gap-2">
            <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">{title}</p>
            <h1 className="font-display text-[clamp(30px,6vw,56px)] uppercase leading-[0.9] tracking-[-0.02em]">
              {user ? user.name : ""}
            </h1>
            <p className="max-w-[56ch] text-sm leading-relaxed opacity-80">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-cardamom bg-spice px-3 py-1 font-display text-[11px] uppercase tracking-[0.12em]">
              {user ? (roleLabel[user.role] ?? user.role) : ""}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-full border border-gold px-4 py-2 font-display text-[11px] uppercase tracking-[0.1em] text-gold hover:bg-gold/10"
            >
              Sair
            </button>
          </div>
        </header>
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:flex">
      {/* ===== Desktop: sidebar fixa, retratil ===== */}
      <aside
        aria-label="Menu do painel (desktop)"
        className={`sticky top-0 hidden h-screen flex-col self-start overflow-y-auto border-r border-dotted border-gold bg-clove px-3 py-4 transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        <SidebarContent collapsed={collapsed} badges={badges} onToggleCollapse={toggleCollapsed} />
        <div className={`mt-auto flex flex-col gap-1 border-t border-dotted border-gold/30 pt-3 ${collapsed ? "items-center" : ""}`}>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            title={collapsed ? "Ver o site" : undefined}
            className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-xs opacity-75 hover:bg-gold/10 ${collapsed ? "justify-center px-0" : ""}`}
          >
            <span aria-hidden="true">↗</span>
            {!collapsed ? <span>Ver o site</span> : null}
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title={collapsed ? "Sair" : undefined}
            className={`flex items-center gap-2.5 rounded-full px-3 py-2 text-left text-xs opacity-75 hover:bg-gold/10 ${collapsed ? "justify-center px-0" : ""}`}
          >
            <span aria-hidden="true">⎋</span>
            {!collapsed ? <span>Sair</span> : null}
          </button>
        </div>
      </aside>

      {/* ===== Mobile: topbar + drawer ===== */}
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-dotted border-gold bg-clove px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir menu"
          className="grid h-9 w-9 place-items-center rounded-full border border-cardamom text-base text-gold"
        >
          ☰
        </button>
        <span className="font-display text-sm uppercase tracking-[0.14em]">Destak</span>
        <span className="ml-auto grid h-7 w-7 place-items-center rounded-full bg-gold text-[10px] font-bold text-clove">
          {user ? user.name.slice(0, 2).toUpperCase() : "?"}
        </span>
      </div>

      {drawerOpen ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/55 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col overflow-y-auto border-r border-dotted border-gold bg-clove px-3 py-4 transition-transform duration-200 lg:hidden ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Menu do painel"
      >
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Fechar menu"
          className="mb-2 grid h-8 w-8 place-items-center self-start rounded-full border border-cardamom text-sm text-gold"
        >
          ✕
        </button>
        <SidebarContent collapsed={false} badges={badges} onToggleCollapse={() => setDrawerOpen(false)} />
        <div className="mt-auto flex flex-col gap-1 border-t border-dotted border-gold/30 pt-3">
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 rounded-full px-3 py-2 text-xs opacity-75 hover:bg-gold/10"
          >
            <span aria-hidden="true">↗</span> Ver o site
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-2.5 rounded-full px-3 py-2 text-left text-xs opacity-75 hover:bg-gold/10"
          >
            <span aria-hidden="true">⎋</span> Sair
          </button>
        </div>
      </aside>

      {/* ===== Conteudo ===== */}
      <main className="mx-auto w-full max-w-[1100px] flex-1 px-5 py-8">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-dotted border-gold/40 pb-5">
          <div className="flex flex-col gap-2">
            <p className="text-[11px] uppercase tracking-[0.16em] opacity-75">{title}</p>
            <h1 className="font-display text-[clamp(28px,5vw,48px)] uppercase leading-[0.9] tracking-[-0.02em]">
              {user ? user.name : ""}
            </h1>
            <p className="max-w-[56ch] text-sm leading-relaxed opacity-80">{subtitle}</p>
          </div>
          <span className="rounded-full border border-cardamom bg-spice px-3 py-1 font-display text-[11px] uppercase tracking-[0.12em]">
            {user ? (roleLabel[user.role] ?? user.role) : ""}
          </span>
        </header>

        {children}
      </main>
    </div>
  );
}

export function PlaceholderCard({
  title,
  description,
  stage,
  href,
}: {
  title: string;
  description: string;
  stage: string;
  href?: string;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl uppercase leading-tight">{title}</h2>
        <span className="rounded-full border border-cardamom px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] opacity-75">
          {stage}
        </span>
      </div>
      <p className="text-sm leading-relaxed opacity-80">{description}</p>
    </>
  );

  if (href) {
    return (
      <Link
        to={href}
        className="flex flex-col gap-3 rounded-[6px] bg-spice p-6 hover:bg-spice/80"
      >
        {content}
      </Link>
    );
  }

  return <article className="flex flex-col gap-3 rounded-[6px] bg-spice p-6">{content}</article>;
}
