import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, ThemeToggle } from "@/components/ui";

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
        className={`grid h-8 w-8 place-items-center rounded-[4px] border border-stone text-sm text-ash transition-colors hover:bg-linen hover:text-ink ${
          collapsed ? "self-center" : "self-end"
        }`}
        aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
        title={collapsed ? "Expandir menu" : "Recolher menu"}
      >
        ☰
      </button>

      <div className={`flex items-center gap-2.5 px-2 pb-3 ${collapsed ? "justify-center px-0" : ""}`}>
        <span className="grid h-8 w-8 flex-none place-items-center rounded-[4px] bg-ink font-display text-sm font-medium text-parchment">
          D
        </span>
        {!collapsed ? (
          <span className="leading-none">
            <b className="block font-display text-[15px] font-medium tracking-[-0.01em]">Destak</b>
            <small className="mt-0.5 block font-mono text-[9px] uppercase tracking-[0.004em] text-ash">
              Painel
            </small>
          </span>
        ) : null}
      </div>

      {navGroups.map((group) => (
        <div key={group.label} className="mt-3 flex flex-col gap-1">
          {!collapsed ? (
            <span className="px-3 font-mono text-[10px] uppercase tracking-[0.004em] text-mist">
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
                  "relative flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-[13px] transition-colors",
                  collapsed ? "justify-center px-0" : "",
                  active
                    ? "bg-linen font-medium text-forest"
                    : "text-driftwood hover:bg-linen/60 hover:text-ink",
                ].join(" ")}
              >
                <span aria-hidden="true" className="w-[18px] text-center text-[13px]">
                  {item.icon}
                </span>
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
                {!collapsed && badge > 0 ? (
                  <b className="ml-auto rounded-[4px] bg-crimson px-1.5 py-0.5 text-[10px] font-medium text-parchment">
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
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-stone pb-6">
          <div className="flex flex-col gap-2">
            <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">{title}</p>
            <h1 className="font-display text-[clamp(28px,5vw,44px)] leading-[1.1] tracking-[-0.02em] text-ink">
              {user ? user.name : ""}
            </h1>
            <p className="max-w-[56ch] text-sm leading-relaxed text-driftwood">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Badge>{user ? (roleLabel[user.role] ?? user.role) : ""}</Badge>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-[4px] border border-stone px-4 py-2 text-[13px] font-medium text-driftwood transition-colors hover:border-ash hover:text-ink"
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
        className={`sticky top-0 hidden h-screen flex-col self-start overflow-y-auto border-r border-stone bg-bone px-3 py-4 transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        <SidebarContent collapsed={collapsed} badges={badges} onToggleCollapse={toggleCollapsed} />
        <div className={`mt-auto flex flex-col gap-1 border-t border-stone pt-3 ${collapsed ? "items-center" : ""}`}>
          <ThemeToggle className={collapsed ? "justify-center px-0" : ""} />
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            title={collapsed ? "Ver o site" : undefined}
            className={`flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-xs text-driftwood transition-colors hover:bg-linen hover:text-ink ${collapsed ? "justify-center px-0" : ""}`}
          >
            <span aria-hidden="true">↗</span>
            {!collapsed ? <span>Ver o site</span> : null}
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title={collapsed ? "Sair" : undefined}
            className={`flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-left text-xs text-driftwood transition-colors hover:bg-linen hover:text-ink ${collapsed ? "justify-center px-0" : ""}`}
          >
            <span aria-hidden="true">⎋</span>
            {!collapsed ? <span>Sair</span> : null}
          </button>
        </div>
      </aside>

      {/* ===== Mobile: topbar + drawer ===== */}
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-stone bg-bone px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir menu"
          className="grid h-9 w-9 place-items-center rounded-[4px] border border-stone text-base text-ash"
        >
          ☰
        </button>
        <span className="font-display text-sm font-medium tracking-[-0.01em]">Destak</span>
        <ThemeToggle className="ml-auto" />
        <span className="grid h-7 w-7 place-items-center rounded-[4px] bg-ink text-[10px] font-medium text-parchment">
          {user ? user.name.slice(0, 2).toUpperCase() : "?"}
        </span>
      </div>

      {drawerOpen ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col overflow-y-auto border-r border-stone bg-bone px-3 py-4 transition-transform duration-200 lg:hidden ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Menu do painel"
      >
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Fechar menu"
          className="mb-2 grid h-8 w-8 place-items-center self-start rounded-[4px] border border-stone text-sm text-ash"
        >
          ✕
        </button>
        <SidebarContent collapsed={false} badges={badges} onToggleCollapse={() => setDrawerOpen(false)} />
        <div className="mt-auto flex flex-col gap-1 border-t border-stone pt-3">
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-xs text-driftwood hover:bg-linen hover:text-ink"
          >
            <span aria-hidden="true">↗</span> Ver o site
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-left text-xs text-driftwood hover:bg-linen hover:text-ink"
          >
            <span aria-hidden="true">⎋</span> Sair
          </button>
        </div>
      </aside>

      {/* ===== Conteudo ===== */}
      <main className="mx-auto w-full max-w-[1100px] flex-1 px-5 py-8">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-stone pb-5">
          <div className="flex flex-col gap-2">
            <p className="font-mono text-xs uppercase tracking-[0.004em] text-ash">{title}</p>
            <h1 className="font-display text-[clamp(26px,4vw,40px)] leading-[1.1] tracking-[-0.02em] text-ink">
              {user ? user.name : ""}
            </h1>
            <p className="max-w-[56ch] text-sm leading-relaxed text-driftwood">{subtitle}</p>
          </div>
          <Badge>{user ? (roleLabel[user.role] ?? user.role) : ""}</Badge>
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
        <h2 className="font-display text-lg font-medium tracking-[-0.01em] text-ink">{title}</h2>
        <Badge size="sm">{stage}</Badge>
      </div>
      <p className="text-sm leading-relaxed text-driftwood">{description}</p>
    </>
  );

  if (href) {
    return (
      <Link
        to={href}
        className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6 shadow-[0_0_0_0_rgba(0,0,0,0)] transition-shadow hover:shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.08)]"
      >
        {content}
      </Link>
    );
  }

  return (
    <article className="flex flex-col gap-3 rounded-[4px] border border-stone bg-bone p-6">
      {content}
    </article>
  );
}
