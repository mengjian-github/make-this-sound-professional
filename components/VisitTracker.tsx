"use client";
// The conversion funnel's first step ("visited"): one explicit visit event per
// page load, distinct from the kit's own page_view, reported through the site's
// measurement helper. Runs after the document is ready, deduplicated by the
// events module itself.
import { useEffect } from "react";
import { track } from "@/lib/shipsite-events";

let sentThisLoad = false;

export function VisitTracker() {
  useEffect(() => {
    if (sentThisLoad) return;
    sentThisLoad = true;
    const send = () => track("visit", { path: location.pathname }, { kit: true });
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", send, { once: true });
    } else {
      send();
    }
  }, []);
  return null;
}
