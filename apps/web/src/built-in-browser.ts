// Apps that open links in a browser of their own and say so in its name.
const apps = ["Telegram", "Zalo", "FBAN", "FBAV", "Instagram", "Line/", "MicroMessenger"];

/** A guess at a browser inside another app, where Google refuses to sign anyone in. */
export function isBuiltInBrowser(userAgent: string): boolean {
  const isAndroidWebView = userAgent.includes("; wv)");
  // Real browsers on these name Safari, whoever makes them. A view inside an app does not.
  const isAppleWebView =
    /iPhone|iPad/.test(userAgent) &&
    userAgent.includes("AppleWebKit") &&
    !userAgent.includes("Safari/");
  return isAndroidWebView || isAppleWebView || apps.some((name) => userAgent.includes(name));
}
