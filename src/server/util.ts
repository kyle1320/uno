import * as appInsights from "applicationinsights";

export function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

export class Timer {
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private date: number | null = null;
  private callback: (() => void) | null = null;

  public set(date: number | null, cb: (() => void) | null = null) {
    this.callback = cb;

    if (this.date !== date) {
      this.date = date;
      this.tick();
    }
  }

  public cancel() {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
    this.date = null;
    this.callback = null;
  }

  private tick = () => {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }

    if (this.date == null) {
      return;
    }

    const now = Date.now();
    if (now >= this.date) {
      const cb = this.callback;
      this.date = null;
      this.callback = null;
      cb?.();
    } else {
      this.timeout = setTimeout(this.tick, this.date - now);
    }
  };
}
