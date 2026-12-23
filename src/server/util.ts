import * as appInsights from "applicationinsights";

let telemetryFailed = false;

// Telemetry failures (e.g. a misconfigured Application Insights client) must never break the game server.
export function track(send: (ai: appInsights.TelemetryClient) => void) {
  const client = appInsights.defaultClient;
  if (!client || telemetryFailed) return;
  try {
    send(client);
  } catch (e) {
    telemetryFailed = true;
    console.warn("Disabling telemetry after error:", e);
  }
}
