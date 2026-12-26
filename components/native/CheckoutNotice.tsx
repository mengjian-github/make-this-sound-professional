"use client";
// Dismissible notice shown when a visitor lands on /pricing/ from
// /api/pay/checkout?plan=... (…?checkout=unavailable): the checkout is not
// connected yet and nothing was charged. Plain client component so the
// static pricing page stays static.
import { useEffect, useState } from "react";

export default function CheckoutNotice() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("checkout") === "unavailable") setShow(true);
  }, []);

  if (!show) return null;

  return (
    <div className="ss-checkout-notice" role="status" data-checkout-unavailable-notice="">
      <p>
        Checkout isn&apos;t connected yet — please try again later. You have not been charged.
      </p>
      <button type="button" className="btn btn-secondary" onClick={() => setShow(false)}>
        Dismiss
      </button>
    </div>
  );
}
