"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import clsx from "clsx";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  Clock,
  Database,
  FileText,
  FolderKanban,
  HelpCircle,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Receipt,
  Search,
  Users,
  X,
} from "lucide-react";
import { logout } from "@/app/actions/auth";
import { Logo } from "@/components/logo";
import { WorkspaceBadge } from "@/components/workspace-badge";

export interface NavUser {
  name: string;
  email: string;
  role: "ADMIN" | "MANAGER" | "SPECIALIST" | "EXECUTIVE" | "PLANNING";
  organizationName?: string;
  canSwitchWorkspace?: boolean;
}

type Role = NavUser["role"];

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  roles?: Role[];
}

interface NavSection {
  title: string;
  items: NavItem[];
}

/**
 * Navegação lateral sobre a moldura: seções com rótulo em maiúsculas,
 * item ativo elevado (branco com sombra). O papel do usuário filtra itens e
 * seções vazias.
 */
const SECTIONS: NavSection[] = [
  {
    title: "Trabalho",
    items: [
      { href: "/", label: "Painel", icon: LayoutDashboard },
      {
        href: "/my-work",
        label: "Minhas demandas",
        icon: Inbox,
        roles: ["ADMIN", "MANAGER", "SPECIALIST"],
      },
      {
        href: "/hours",
        label: "Minhas horas",
        icon: Clock,
        roles: ["ADMIN", "MANAGER", "SPECIALIST"],
      },
      {
        href: "/workload",
        label: "Carga da equipe",
        icon: Users,
        roles: ["ADMIN", "MANAGER"],
      },
    ],
  },
  {
    title: "Carteira",
    items: [
      { href: "/projects", label: "Projetos", icon: FolderKanban },
      { href: "/documents", label: "Documentos", icon: FileText },
      { href: "/meetings", label: "Reuniões", icon: CalendarClock },
      { href: "/measurements", label: "Medições", icon: Receipt, roles: ["ADMIN", "MANAGER"] },
      {
        href: "/signals",
        label: "Sinais",
        icon: Activity,
        roles: ["ADMIN", "MANAGER", "EXECUTIVE"],
      },
    ],
  },
  {
    title: "Análise",
    items: [{ href: "/reports", label: "Painéis e relatórios", icon: BarChart3 }],
  },
  {
    title: "Administração",
    items: [
      { href: "/settings/registers", label: "Cadastros", icon: Database, roles: ["ADMIN", "MANAGER"] },
      { href: "/settings/prazos", label: "Prazos e avanço", icon: CalendarClock, roles: ["ADMIN", "MANAGER"] },
      { href: "/users", label: "Usuários", icon: Users, roles: ["ADMIN"] },
      { href: "/settings/acc", label: "Integração ACC", icon: Plug, roles: ["ADMIN"] },
    ],
  },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

/** Seção + item do menu correspondentes à rota atual (para a trilha). */
function currentCrumb(pathname: string): { group: string; label: string } | null {
  let best: { group: string; label: string; len: number } | null = null;
  for (const s of SECTIONS) {
    for (const i of s.items) {
      if (isActive(pathname, i.href) && (!best || i.href.length > best.len)) {
        best = { group: s.title, label: i.label, len: i.href.length };
      }
    }
  }
  if (best) return { group: best.group, label: best.label };
  if (pathname.startsWith("/account")) return { group: "Conta", label: "Alterar senha" };
  if (pathname.startsWith("/milestones")) return { group: "Carteira", label: "Marcos" };
  return null;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

const iconButton =
  "inline-flex items-center justify-center rounded-lg p-2 text-ink-soft transition-colors duration-[120ms] hover:bg-sunken hover:text-ink";

function Sidebar({
  user,
  pathname,
  collapsed,
  onToggle,
  onNavigate,
}: {
  user: NavUser;
  pathname: string;
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const sections = SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.roles || i.roles.includes(user.role)),
  })).filter((s) => s.items.length > 0);

  return (
    <div className="flex h-full flex-col gap-3.5 px-2.5 py-3.5">
      <div
        className={clsx(
          "flex min-h-[30px] items-center",
          collapsed ? "justify-center" : "justify-between pl-1.5 pr-1",
        )}
      >
        {collapsed ? null : (
          <Link href="/" onClick={onNavigate} aria-label="Ir para o Painel" className="inline-flex">
            <Logo size={22} />
          </Link>
        )}
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
            className="inline-flex rounded-md p-1.5 text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          >
            {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.75} /> : <PanelLeftClose size={16} strokeWidth={1.75} />}
          </button>
        ) : null}
      </div>

      {collapsed ? null : (
        <WorkspaceBadge
          name={user.organizationName ?? "Carteira principal"}
          canSwitch={user.canSwitchWorkspace}
          canRename={user.role === "ADMIN" && Boolean(user.organizationName)}
          onNavigate={onNavigate}
        />
      )}

      <nav className="flex flex-1 flex-col gap-4 overflow-y-auto">
        {sections.map((section) => (
          <div key={section.title} className="flex flex-col gap-0.5">
            {collapsed ? (
              <div className="mx-2 mb-1.5 border-t border-line" />
            ) : (
              <p className="mb-1 px-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-faint">
                {section.title}
              </p>
            )}
            {section.items.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex h-[34px] items-center gap-2.5 rounded-lg text-[13px] transition-colors duration-[120ms]",
                    collapsed ? "justify-center" : "px-2.5",
                    active
                      ? "bg-surface font-medium text-ink shadow-[var(--shadow-sm),inset_0_0_0_1px_var(--color-line)]"
                      : "text-slate-600 hover:bg-ink/[0.045] hover:text-ink",
                  )}
                >
                  <Icon size={16} strokeWidth={1.75} className={active ? "text-accent" : undefined} />
                  {collapsed ? null : <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}

/**
 * Casca da aplicação: menu lateral sobre a moldura clara e uma única
 * superfície branca arredondada (14px), com barra superior fixa e
 * translúcida dentro dela.
 */
export function AppShell({
  user,
  children,
}: {
  user: NavUser | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => setDrawerOpen(false), [pathname]);

  if (!user) {
    return <main className="mx-auto max-w-[1400px] px-6 py-6">{children}</main>;
  }

  const crumb = currentCrumb(pathname);

  return (
    <div className="flex min-h-screen bg-frame">
      <aside
        className={clsx(
          "sticky top-0 hidden h-screen shrink-0 transition-[width] duration-[180ms] ease-[cubic-bezier(.22,1,.36,1)] md:block",
          collapsed ? "w-[60px]" : "w-[248px]",
        )}
      >
        <Sidebar
          user={user}
          pathname={pathname}
          collapsed={collapsed}
          onToggle={() => setCollapsed((v) => !v)}
        />
      </aside>

      <div className="m-2 flex min-h-[calc(100vh-1rem)] min-w-0 flex-1 flex-col overflow-clip rounded-[14px] border border-line bg-surface shadow-sm md:ml-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white/85 px-4 backdrop-blur-[8px] sm:px-5">
          <button
            type="button"
            aria-label="Abrir menu"
            onClick={() => setDrawerOpen(true)}
            className={clsx(iconButton, "md:hidden")}
          >
            <Menu size={18} strokeWidth={1.75} />
          </button>

          <div className="hidden min-w-0 flex-1 basis-0 truncate text-[13px] text-ink-soft sm:block">
            {crumb ? (
              <>
                {crumb.group}
                <span className="mx-1.5 text-ink-faint">/</span>
                <span className="font-medium text-ink">{crumb.label}</span>
              </>
            ) : null}
          </div>

          <form action="/documents" className="relative w-full min-w-0 sm:max-w-[360px] sm:flex-[0_1_360px]">
            <Search
              size={15}
              strokeWidth={1.75}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft"
            />
            <input
              name="q"
              placeholder="Pesquisar documentos…"
              className="h-[30px] w-full rounded-full border border-line bg-surface pl-[33px] pr-4 text-[13px] text-ink shadow-xs placeholder:text-ink-faint focus:border-accent focus:outline-none"
            />
          </form>

          <div className="flex shrink-0 items-center justify-end gap-0.5 sm:flex-1 sm:basis-0">
            <button type="button" aria-label="Notificações" title="Notificações" className={iconButton}>
              <Bell size={17} strokeWidth={1.75} />
            </button>
            <button type="button" aria-label="Ajuda" title="Ajuda" className={clsx(iconButton, "hidden sm:inline-flex")}>
              <HelpCircle size={17} strokeWidth={1.75} />
            </button>
            <Link href="/account/password" aria-label="Alterar senha" title="Alterar senha" className={iconButton}>
              <KeyRound size={17} strokeWidth={1.75} />
            </Link>
            <form action={logout}>
              <button type="submit" aria-label="Sair" title="Sair" className={iconButton}>
                <LogOut size={17} strokeWidth={1.75} />
              </button>
            </form>
            <span className="mx-1.5 hidden h-5 w-px bg-line sm:block" />
            <span
              title={`${user.name} — ${user.email}`}
              className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-navy text-[11px] font-semibold text-white"
            >
              {initials(user.name)}
            </span>
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 sm:px-8 sm:pb-8 sm:pt-6">
          <div className="mx-auto max-w-[1600px]">{children}</div>
          <footer className="mx-auto mt-10 max-w-[1600px] text-xs text-ink-faint">
            DRI é indicador antecipado, não previsão. Score com confiança
            baixa significa dado insuficiente — não ausência de risco.
          </footer>
        </main>
      </div>

      {drawerOpen ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 animate-dp-fade-in bg-navy/40 backdrop-blur-[4px]"
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-frame shadow-lg">
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-2 top-3.5 z-10 rounded-md p-1.5 text-ink-soft hover:bg-sunken"
            >
              <X size={16} />
            </button>
            <Sidebar
              user={user}
              pathname={pathname}
              collapsed={false}
              onNavigate={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      ) : null}
    </div>
  );
}
