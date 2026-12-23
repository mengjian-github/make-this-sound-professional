"use client";

import { useState } from "react";

type Status = "idle" | "sending" | "sent" | "error";

/**
 * The contact page's form. It posts to this site's own Worker
 * (POST /api/_site/contact, which stores the message in the site's D1 table)
 * and writes the outcome into the status line, never a promise of an address.
 */
export function ContactForm({ path = "/contact/" }: { path?: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [note, setNote] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();

    if (!email || !message) {
      setStatus("error");
      setNote("Add your email address and a message so there is something to answer.");
      return;
    }

    setStatus("sending");
    setNote("");
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, message, path }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.ok && body.ok) {
        setStatus("sent");
        setNote("Your message is stored. You will get an answer at the address you gave.");
        form.reset();
      } else if (body.error === "rate_limited") {
        setStatus("error");
        setNote("That is several messages in a minute. Wait a moment and send it again.");
      } else {
        setStatus("error");
        setNote("The message could not be stored. Please try again in a moment.");
      }
    } catch {
      setStatus("error");
      setNote("The message could not be stored. Check your connection and try again.");
    }
  }

  const sending = status === "sending";

  return (
    <form className="mtsp-contact" data-shipsite-contact onSubmit={onSubmit} noValidate>
      <div className="mtsp-contact__row">
        <label className="ss-field-label" htmlFor="contact-email">
          Your email
        </label>
        <input
          className="ss-field-input"
          id="contact-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </div>
      <div className="mtsp-contact__row">
        <label className="ss-field-label" htmlFor="contact-message">
          Message
        </label>
        <textarea
          className="ss-field-input mtsp-contact__textarea"
          id="contact-message"
          name="message"
          rows={6}
          placeholder="What went wrong, what you expected instead, and the plan or date involved if it is about billing."
          required
        />
      </div>
      <button className="ss-primary mtsp-contact__submit" type="submit" aria-busy={sending} disabled={sending}>
        {sending ? "Sending…" : "Send the message"}
      </button>
      <p
        className={`mtsp-contact__status${status === "error" ? " is-error" : ""}${status === "sent" ? " is-sent" : ""}`}
        data-shipsite-status
        role="status"
        aria-live="polite"
      >
        {note}
      </p>
    </form>
  );
}
