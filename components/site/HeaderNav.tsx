"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

interface NavLink {
  label: string;
  href: string;
}

export function HeaderNav({
  links,
  plansCta,
  menuLabels,
  currentPathOverride,
}: {
  links: NavLink[];
  plansCta: NavLink;
  menuLabels: { open: string; close: string };
  /** Optional explicit path; when absent the router's pathname decides
   * aria-current, so pages never have to pass their own path. */
  currentPathOverride?: string;
}) {
  const routerPathname = usePathname();
  const pathname = currentPathOverride ?? routerPathname;
  const [open, setOpen] = useState(false);
  const current = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href.replace(/\/$/, ""));

  return (
    <>
      <nav className="ss-nav" aria-label="Main">
        <ul>
          {links.map((link) => (
            <li key={link.href}>
              <Link href={link.href} aria-current={current(link.href) ? "page" : undefined}>
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <a className="ss-header-cta" href={plansCta.href}>
        {plansCta.label}
      </a>
      <button
        type="button"
        className="ss-menu-button"
        aria-expanded={open}
        aria-label={open ? menuLabels.close : menuLabels.open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{open ? "✕" : "☰"}</span>
      </button>
      {open ? (
        <nav className="ss-mobile-menu" aria-label="Main menu">
          <ul>
            {[...links, plansCta].map((link) => (
              <li key={link.href}>
                <Link href={link.href} onClick={() => setOpen(false)}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </>
  );
}
