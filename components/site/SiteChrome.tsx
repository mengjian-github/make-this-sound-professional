"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { siteConfig, type SiteConfig } from "@/lib/site-config";
import { SiteEvents } from "@/components/SiteEvents";
import { AccountArea } from "@/components/AccountArea";
import "./chrome.css";

interface SiteHeaderProps {
  /** The site's config. The current path is read from the router inside
   * this component, so aria-current never depends on the caller. */
  config?: SiteConfig;
  /** Accepted for compatibility; aria-current always comes from usePathname. */
  currentPath?: string;
}

/** The shared chrome: a styled bar with the brand at the left, the nav links
 * grouped compactly beside it and the page action at the right end, and a
 * footer with the config's groups and smallprint. */
export function SiteHeader({ config = siteConfig, currentPath: _currentPath }: SiteHeaderProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = head.current;
    const trigger = bar?.querySelector<HTMLButtonElement>(".ss-menu-button");
    if (!bar || !trigger) return;
    const narrow = window.matchMedia("(max-width: 1120px)");
    const reset = () => {
      setOpen(false);
    };
    const outside = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (!trigger.contains(node) && !bar.querySelector("#site-main-menu")?.contains(node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (trigger.getAttribute("aria-expanded") !== "true") return;
      setOpen(false);
      trigger.focus({ preventScroll: true });
    };
    narrow.addEventListener("change", reset);
    document.addEventListener("focusin", outside);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      narrow.removeEventListener("change", reset);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const links = config.nav.filter((item) => !/^\/pricing\/?$/.test(item.href));
  const current = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href.replace(/\/$/, ""));

  return (
    <header ref={head} className="ss-header">
      <a
        href="#main"
        className="ss-skip"
        onClick={() => {
          /* A hash jump moves the URL, not focus; give focus to the content
           * start so the next Tab continues from there. */
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="ss-header-inner">
        <a className="ss-brand" href="/" aria-label={config.brandName}>
          {config.brandLogo ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img className="brand-logo" src={config.brandLogo} alt="" width={30} height={30} />
          ) : null}
          <span className="ss-brand-name">{config.brandName}</span>
        </a>
        <nav className="ss-nav" aria-label="Main">
          <ul>
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={current(link.href) ? "page" : undefined}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ss-header-actions">
          <a className="ss-header-cta" aria-current={current("/pricing/") ? "page" : undefined} href="/pricing/">
            See the plans
          </a>
          <AccountArea />
        </div>
        <button
          type="button"
          className="ss-menu-button"
          aria-controls="site-main-menu"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <span aria-hidden="true">{open ? "✕" : "☰"}</span>
        </button>
        {open ? (
          <nav id="site-main-menu" className="ss-mobile-menu" aria-label="Main menu">
            <ul>
              {[...links, { label: "See the plans", href: "/pricing/" }].map((link) => (
                <li key={link.href}>
                  <Link href={link.href} onClick={() => setOpen(false)}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
            <AccountArea layout="list" />
          </nav>
        ) : null}
      </div>
      <SiteEvents />
    </header>
  );
}

interface SiteFooterProps {
  config?: SiteConfig;
}

export function SiteFooter({ config = siteConfig }: SiteFooterProps) {
  return (
    <footer className="ss-footer">
      <div className="ss-footer-inner">
        <div className="ss-footer-brand">
          <span className="ss-brand-name">{config.brandName}</span>
          {config.footerNote ? (
            <p className="ss-footer-note">{config.footerNote}</p>
          ) : null}
        </div>
        {(config.footerGroups ?? []).map((group) => (
          <nav key={group.title} className="ss-footer-group" aria-label={group.title}>
            <h2>{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} data-shipsite-billing-portal={link.href === "/api/pay/portal" ? "true" : undefined}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
