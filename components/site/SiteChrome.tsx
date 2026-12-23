import { siteConfig, type SiteConfig } from "@/lib/site-config";
import { SiteEvents } from "@/components/SiteEvents";
import { HeaderNav } from "./HeaderNav";
import "./chrome.css";

interface SiteHeaderProps {
  /** The site's config. Pages pass it; the current path is read from the
   * router inside HeaderNav so aria-current never depends on the caller. */
  config?: SiteConfig;
  /** Optional override for the path aria-current marks. */
  currentPath?: string;
}

/** The shared chrome: a styled bar with the brand at the left, the nav links
 * grouped compactly beside it and the page action at the right end, and a
 * footer with the config's groups and smallprint. */
export function SiteHeader({ config = siteConfig, currentPath }: SiteHeaderProps) {
  const cfg = config ?? siteConfig;
  return (
    <header className="ss-header">
      <a href="#main" className="ss-skip">
        Skip to content
      </a>
      <div className="ss-header-inner">
        <a className="ss-brand" href="/" aria-label={cfg.brandName}>
          {cfg.brandLogo ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img className="brand-logo" src={cfg.brandLogo} alt="" width={30} height={30} />
          ) : null}
          <span className="ss-brand-name">{cfg.brandName}</span>
        </a>
        <HeaderNav
          links={cfg.nav.map((l) => ({ label: l.label, href: l.href }))}
          currentPathOverride={currentPath}
          plansCta={{ label: "See the plans", href: "/pricing/" }}
          menuLabels={{ open: "Open menu", close: "Close menu" }}
        />
      </div>
      <SiteEvents />
    </header>
  );
}

interface SiteFooterProps {
  config?: SiteConfig;
}

export function SiteFooter({ config }: SiteFooterProps) {
  const cfg = config ?? siteConfig;
  return (
    <footer className="ss-footer">
      <div className="ss-footer-inner">
        <div className="ss-footer-brand">
          <span className="ss-brand-name">{cfg.brandName}</span>
          {cfg.footerNote ? (
            <p className="ss-footer-note">{cfg.footerNote}</p>
          ) : null}
        </div>
        {(cfg.footerGroups ?? []).map((group) => (
          <nav key={group.title} className="ss-footer-group" aria-label={group.title}>
            <h2>{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
