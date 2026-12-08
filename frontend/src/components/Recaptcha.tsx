import { useEffect, useRef, useState } from "react";

interface RecaptchaApi {
  ready: (callback: () => void) => void;
  render: (container: HTMLElement, options: {
    sitekey: string;
    theme: "light" | "dark";
    callback: (token: string) => void;
    "expired-callback": () => void;
    "error-callback": () => void;
  }) => number;
  reset: (widgetId?: number) => void;
}

declare global {
  interface Window { grecaptcha?: RecaptchaApi }
}

let apiPromise: Promise<RecaptchaApi> | undefined;

function waitUntilReady(api: RecaptchaApi): Promise<RecaptchaApi> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("reCAPTCHA initialization timed out")), 15000);
    api.ready(() => {
      window.clearTimeout(timeout);
      resolve(api);
    });
  });
}

function loadScript(): Promise<RecaptchaApi> {
  if (window.grecaptcha) return waitUntilReady(window.grecaptcha);
  return new Promise<RecaptchaApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.google.com/recaptcha/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.recaptchaApi = "true";
    const timeout = window.setTimeout(() => {
      script.remove();
      reject(new Error("reCAPTCHA script loading timed out"));
    }, 15000);
    script.onload = () => {
      window.clearTimeout(timeout);
      if (!window.grecaptcha) {
        script.remove();
        reject(new Error("reCAPTCHA did not load"));
        return;
      }
      void waitUntilReady(window.grecaptcha).then(resolve, reject);
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("reCAPTCHA could not be loaded"));
    };
    document.head.appendChild(script);
  });
}

function loadRecaptcha(): Promise<RecaptchaApi> {
  if (window.grecaptcha) return waitUntilReady(window.grecaptcha);
  if (apiPromise) return apiPromise;
  apiPromise = (async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await loadScript();
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 700 * (attempt + 1)));
      }
    }
    throw lastError;
  })().catch((error: unknown) => {
    apiPromise = undefined;
    throw error;
  });
  return apiPromise;
}

export function Recaptcha({ siteKey, value, onChange, resetVersion }: {
  siteKey: string;
  value: string;
  onChange: (token: string) => void;
  resetVersion: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let widgetId: number | undefined;
    setLoadFailed(false);
    onChange("");
    void loadRecaptcha().then((api) => {
      if (!active || !containerRef.current) return;
      containerRef.current.replaceChildren();
      widgetId = api.render(containerRef.current, {
        sitekey: siteKey,
        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
        callback: (token) => { if (active) onChange(token); },
        "expired-callback": () => { if (active) onChange(""); },
        "error-callback": () => { if (active) onChange(""); },
      });
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => {
      active = false;
      if (widgetId !== undefined && window.grecaptcha) window.grecaptcha.reset(widgetId);
    };
  }, [siteKey, resetVersion, loadAttempt, onChange]);

  return <div className="grid gap-1" aria-label="reCAPTCHA verification">
    <div ref={containerRef} />
    {loadFailed && <div role="alert" className="flex items-center gap-2 text-xs text-destructive"><span>reCAPTCHA could not load.</span><button type="button" className="underline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Retry</button></div>}
    {!value && !loadFailed && <span className="sr-only">Complete the reCAPTCHA checkbox before signing in.</span>}
  </div>;
}
