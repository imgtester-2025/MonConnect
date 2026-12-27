"use client";

import Link from "next/link";
import { useAdmin } from "@/components/admin/admin-shell";
import { adminPath, type AdminSection } from "@/lib/admin/access";
import { href } from "@/lib/routes";

/** A link to an admin page, or to one part of it. On the same page only the address changes, so nothing typed is lost. */
export function ToolLink({ to, tool, onClick, ...rest }: { to: AdminSection; tool?: string } & Omit<React.ComponentProps<"a">, "href">) {
  const { locale, section } = useAdmin();
  if (tool && to === section) {
    return <a {...rest} href={`#${tool}`} onClick={(e) => { onClick?.(e); window.scrollTo({ top: 0 }); }} />;
  }
  return <Link {...rest} onClick={onClick} href={href(locale, adminPath(to)) + (tool ? `#${tool}` : "")} />;
}
