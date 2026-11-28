"use client";

import { useEffect } from "react";
import EmbedSnippet from "@calcom/embed-snippet";
import {
  buildIntroCallConfig,
  captureLandingAttribution,
  fetchClientIp,
  getCachedClientIp,
  identifyCalBooking,
  INTRO_CALL_LINK,
} from "@/lib/cal-attribution";
import { readReferralTag } from "@/lib/referral-tag";

// Loads Cal.com once per page. EmbedSnippet is Cal's official snippet: it defines the
// window.Cal stub, which queues every command, and injects embed.js on its first call.
// It reuses a window.Cal that the inline booker (home-v11/CalEmbed.tsx) already made.
let calStarted = false;
function startCal() {
  if (calStarted) return;
  calStarted = true;
  EmbedSnippet()("init", { origin: "https://app.cal.com" });
}

// The first interaction warms Cal up, so the modal opens fast. It waits for the page's
// load event, so embed.js never competes with the page's own first load.
function warmUpCal() {
  void fetchClientIp();
  if (document.readyState === "complete") startCal();
  else window.addEventListener("load", startCal, { once: true });
}
const WARM_UP_EVENTS = ["scroll", "touchstart", "mousemove", "keydown"] as const;

/**
 * CalHandler Component
 *
 * Loads Cal.com, handles click events for Cal.com booking modal triggers and
 * stitches successful bookings to PostHog via posthog.identify(email). The
 * source-of-truth 'call_booked' event is captured server-side via the
 * /api/webhooks/cal endpoint.
 *
 * A booking click always opens the modal: it starts Cal itself if the first
 * interaction has not already done so, and the stub queues the modal call until
 * embed.js arrives. (A click can come with no scroll, touch, mouse move or key
 * press before it: assistive-tech activation, some bots.)
 *
 * Listens for clicks on:
 * - Elements with .btn-cta class
 * - Elements with [data-cal-trigger] attribute
 * - Links with href="#book-modal"
 */
export function CalHandler() {
  useEffect(() => {
    captureLandingAttribution();

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      const isBtnCta =
        target.classList.contains("btn-cta") || target.closest(".btn-cta");
      const isCalTrigger =
        target.hasAttribute("data-cal-trigger") ||
        target.closest("[data-cal-trigger]");
      const isBookLink =
        target.getAttribute("href") === "#book-modal" ||
        target.closest('[href="#book-modal"]');

      if (isBtnCta || isCalTrigger || isBookLink) {
        e.preventDefault();
        e.stopPropagation();
        startCal();

        const tag = readReferralTag();
        const currentPath = window.location.pathname || "/";

        window.Cal("modal", {
          calLink: INTRO_CALL_LINK,
          config: buildIntroCallConfig(
            currentPath,
            getCachedClientIp(),
            tag ? { "metadata[lf_tag]": tag } : undefined,
          ),
        });
      }
    };

    document.addEventListener("click", handleClick);
    WARM_UP_EVENTS.forEach((type) =>
      window.addEventListener(type, warmUpCal, { once: true, passive: true })
    );

    // Stitch the anonymous PostHog session to the attendee's email the moment
    // the booking succeeds. The server webhook is the source of truth for the
    // `call_booked` event (it carries utm_source=website, utm_content=page,
    // booking metadata, etc.). This client-side identify exists *only* so that
    // the prior anonymous pageview history merges into the email-keyed person
    // — without it, embed bookers would show up as two separate people in
    // PostHog. Do NOT add a `posthog.capture()` here; it duplicates the server
    // event and pollutes funnels.
    let registered = false;
    const registerBookingListener = () => {
      if (registered || !window.Cal) return;
      registered = true;
      // Deliberately the deprecated `bookingSuccessful`, not `bookingSuccessfulV2`.
      // V2's documented payload carries uid/title/times but NOT attendees, and the
      // attendee email is the only thing this callback needs. Revisit if Cal.com
      // ever exposes attendees on V2 or retires the old event.
      window.Cal("on", {
        action: "bookingSuccessful",
        callback: identifyCalBooking,
      });
    };

    // Cal loads lazily; poll briefly until it's ready, then register once.
    const interval = window.setInterval(() => {
      if (typeof window.Cal === "function") {
        registerBookingListener();
        window.clearInterval(interval);
      }
    }, 500);

    return () => {
      document.removeEventListener("click", handleClick);
      WARM_UP_EVENTS.forEach((type) => window.removeEventListener(type, warmUpCal));
      window.removeEventListener("load", startCal);
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
