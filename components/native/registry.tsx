import type { ComponentType } from "react";
import type { PageContent } from "@/lib/content";
import type { Route, SiteConfig } from "@/lib/site-config";

import HomePage from "./HomePage";
import PricingPage from "./PricingPage";
import FirmButPolitePage from "./FirmButPolitePage";
import HelpMeSoundProfessionalPage from "./HelpMeSoundProfessionalPage";
import HowToDeclineExtraWorkPage from "./HowToDeclineExtraWorkPage";
import MakeThisSoundMoreProfessionalExamplesPage from "./MakeThisSoundMoreProfessionalExamplesPage";
import MakeThisSoundPolitePage from "./MakeThisSoundPolitePage";
import AboutPage from "./AboutPage";
import ContactPage from "./ContactPage";
import PrivacyPage from "./PrivacyPage";
import TermsPage from "./TermsPage";
import CookiesPage from "./CookiesPage";
import RefundPage from "./RefundPage";

// One route → one page component, keyed by normalizeRoutePath(route.path).
// Entries are added only through register_route.
export type NativeRouteProps = {
  /** The page's own copy from content/<page>.json, shaped by lib/content. */
  content: PageContent;
  /** The route the page serves (optional; pages that need it read it). */
  route?: Route | string;
  /** The site's config, when the platform passes it (pages read lib/site-config
   * themselves; this type-only field keeps the renderer's call assignable). */
  config?: SiteConfig;
};

export type RegistryEntry = {
  importPath: string;
  exportName: string;
};

export type Registry = Record<string, RegistryEntry>;

const registry: Registry = {
  "/": { importPath: "./HomePage", exportName: "default" },
  "/pricing/": { importPath: "./PricingPage", exportName: "default" },
  "/firm-but-polite/": { importPath: "./FirmButPolitePage", exportName: "default" },
  "/how-to-decline-extra-work/": { importPath: "./HowToDeclineExtraWorkPage", exportName: "default" },
  "/help-me-sound-professional/": { importPath: "./HelpMeSoundProfessionalPage", exportName: "default" },
  "/make-this-sound-more-professional-examples/": { importPath: "./MakeThisSoundMoreProfessionalExamplesPage", exportName: "default" },
  "/make-this-sound-polite/": { importPath: "./MakeThisSoundPolitePage", exportName: "default" },
  "/about/": { importPath: "./AboutPage", exportName: "default" },
  "/contact/": { importPath: "./ContactPage", exportName: "default" },
  "/privacy/": { importPath: "./PrivacyPage", exportName: "default" },
  "/terms/": { importPath: "./TermsPage", exportName: "default" },
  "/cookies/": { importPath: "./CookiesPage", exportName: "default" },
  "/refund/": { importPath: "./RefundPage", exportName: "default" },
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/pricing": PricingPage,
  "/about": AboutPage,
  "/contact": ContactPage,
  "/privacy": PrivacyPage,
  "/terms": TermsPage,
  "/cookies": CookiesPage,
  "/refund": RefundPage,
  "/firm-but-polite": FirmButPolitePage,
  "/how-to-decline-extra-work": HowToDeclineExtraWorkPage,
  "/help-me-sound-professional": HelpMeSoundProfessionalPage,
  "/make-this-sound-more-professional-examples": MakeThisSoundMoreProfessionalExamplesPage,
  "/make-this-sound-polite": MakeThisSoundPolitePage,
};

export default registry;
