import { onCLS, onINP, onLCP, type Metric } from "web-vitals";

// Web Vitals describe the document load. An Astro navigation can change the
// address before the final measurement arrives. Never include query or hash.
const page = location.origin + location.pathname;
const analytics = window as Window & { gtag?: (...args: unknown[]) => void };

function report(metric: Metric) {
  const scale = metric.name === "CLS" ? 1000 : 1;
  analytics.gtag?.("event", metric.name, {
    value: Math.round(metric.delta * scale),
    metric_value: Math.round(metric.value * scale),
    metric_id: metric.id,
    metric_rating: metric.rating,
    page_location: page,
    non_interaction: true,
  });
}

if (analytics.gtag) {
  onCLS(report);
  onINP(report);
  onLCP(report);
}
