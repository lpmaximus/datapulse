"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import {
  Building2,
  ClipboardList,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  MonitorSmartphone,
  ShieldAlert,
  Users,
  Wrench,
} from "lucide-react";

const ITEMS = [
  { href: "/admin", label: "Visão geral", icon: LayoutDashboard },
  { href: "/admin/usuarios", label: "Usuários", icon: Users },
  { href: "/admin/workspaces", label: "Workspaces", icon: Building2 },
  { href: "/admin/sessoes", label: "Sessões", icon: MonitorSmartphone },
  { href: "/admin/seguranca", label: "Segurança", icon: ShieldAlert },
  { href: "/admin/saude", label: "Saúde do sistema", icon: Gauge },
  { href: "/admin/comunicacao", label: "Aviso e manutenção", icon: Megaphone },
  { href: "/admin/rotinas", label: "Rotinas", icon: Wrench },
  { href: "/admin/auditoria", label: "Auditoria", icon: ClipboardList },
  { href: "/admin/senha", label: "Minha senha", icon: KeyRound },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="space-y-0.5">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={clsx(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
              active ? "bg-accent-soft font-medium text-ink" : "text-ink-soft hover:bg-canvas hover:text-ink",
            )}
          >
            <Icon size={16} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

