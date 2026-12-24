"use client";

// The owner's analytics tags (GA4, Microsoft Clarity, Google Tag Manager,
// Cloudflare Web Analytics, Plausible), rendered on the production build only.
// Shipsite keeps siteConfig.analyticsTags current, so the ids come from
// lib/site-config.json — never from an env var and never hard-coded here.
// Each vendor is loaded only when its key is configured. The bootstrap code
// below is ordinary code in this effect, never injected as script text, so
// CSP's hash allowlist needs no entry for it. Preview builds
// (NEXT_PUBLIC_BUILD_ENV != production) load nothing at all.

import { useEffect } from "react";
import { isPreviewDeployment, siteConfig } from "@/lib/site-config";

/** Clarity's queue function: a callable that also carries its .q queue of
 *  argument lists waiting for the tag script to arrive — exactly where
 *  Clarity's own snippet keeps it (window.clarity.q). */
type ClarityQueueFn = ((...args: unknown[]) => void) & { q?: unknown[] };

/** Append one vendor script to document.head, skipping a src already there
 *  so a re-mount or StrictMode double-effect never loads a tag twice. */
function appendScript(tag: {
  src: string;
  attrs?: Record<string, string>;
  async?: boolean;
  defer?: boolean;
}): void {
  if (document.head.querySelector(`script[src="${tag.src}"]`)) return;
  const script = document.createElement("script");
  script.src = tag.src;
  if (tag.async) script.async = true;
  if (tag.defer) script.defer = true;
  for (const [name, value] of Object.entries(tag.attrs ?? {})) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

export function AnalyticsTags() {
  useEffect(() => {
    // Production only: preview and dev builds never load the owner's tags.
    if (isPreviewDeployment()) return;

    const tags = siteConfig.analyticsTags;
    if (!tags) return;

    // GA4: dataLayer + gtag bootstrap as ordinary code, then the tag script.
    // gtag pushes its arguments object itself: a rest-parameter gtag would
    // push an array, which gtag.js ignores and GA4 records nothing from.
    if (tags.ga4) {
      const ga4 = tags.ga4;
      const w = window as unknown as {
        dataLayer?: unknown[];
        gtag?: (...args: unknown[]) => void;
      };
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag() {
        w.dataLayer?.push(arguments);
      };
      (w.gtag as (...args: unknown[]) => void)("js", new Date());
      (w.gtag as (...args: unknown[]) => void)("config", ga4);
      appendScript({ src: `https://www.googletagmanager.com/gtag/js?id=${ga4}`, async: true });
    }

    // Microsoft Clarity: queue bootstrap (window.clarity.q), then the tag script.
    if (tags.clarity) {
      const clarityId = tags.clarity;
      const w = window as unknown as { clarity?: ClarityQueueFn };
      if (!w.clarity) {
        const queue: unknown[] = [];
        const clarity: ClarityQueueFn = Object.assign(
          function () {
            queue.push(arguments);
          },
          { q: queue }
        );
        w.clarity = clarity;
      }
      appendScript({ src: `https://www.clarity.ms/tag/${clarityId}`, async: true });
    }

    // Google Tag Manager: dataLayer bootstrap, then gtm.js?id=<gtm>.
    if (tags.gtm) {
      const gtm = tags.gtm;
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript({ src: `https://www.googletagmanager.com/gtm.js?id=${gtm}`, async: true });
    }

    // Cloudflare Web Analytics beacon (token in analyticsTags.cloudflare).
    if (tags.cloudflare) {
      appendScript({
        src: "https://static.cloudflareinsights.com/beacon.min.js",
        attrs: { "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }) },
        defer: true,
      });
    }

    // Plausible: src read from the config (never written here). Only an
    // https: src is loaded; anything else is skipped rather than fetched.
    if (tags.plausible?.src) {
      try {
        if (new URL(tags.plausible.src).protocol !== "https:") return;
        const attrs: Record<string, string> = {};
        if (tags.plausible.domain) attrs["data-domain"] = tags.plausible.domain;
        appendScript({ src: tags.plausible.src, attrs, defer: true });
      } catch {
        // Invalid URL: skip the tag rather than fetch it.
      }
    }
  }, []);

  return null;
}
