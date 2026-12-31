import { expect, test } from "vitest";
import { isBuiltInBrowser } from "../src/built-in-browser.ts";

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8)";
const webKit = "AppleWebKit/537.36 (KHTML, like Gecko)";
const chrome = `${webKit} Chrome/131.0.0.0`;

const builtIn: Record<string, string> = {
  "Telegram on Android": `${android} ${chrome} Mobile Safari/537.36 Telegram-Android/11.2.0 (Google Pixel 8; Android 14)`,
  "an Android web view": `Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) ${webKit} Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36`,
  "an iPhone web view": `${iphone} (KHTML, like Gecko) Mobile/15E148`,
  "an iPad web view":
    "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  Zalo: `${iphone} (KHTML, like Gecko) Mobile/15E148 Safari/604.1 Zalo iOS/24.11 ZaloTheme/light`,
  "Facebook on iPhone": `${iphone} (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0;]`,
  Instagram: `${android} ${chrome} Mobile Safari/537.36 Instagram 360.0.0 Android`,
  Line: `${iphone} (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0`,
  WeChat: `${android} ${chrome} Mobile Safari/537.36 MicroMessenger/8.0.54`,
};

const ordinary: Record<string, string> = {
  "Chrome on Windows": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36`,
  "Chrome on Android": `Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36`,
  Edge: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36 Edg/131.0.0.0`,
  "Firefox on Linux": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Firefox on Android": "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
  "Safari on Mac":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  "Safari on iPhone": `${iphone} (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1`,
  "Chrome on iPhone": `${iphone} (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1`,
};

test("built-in browsers are recognised and ordinary ones are not", () => {
  const found = (agents: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(agents).map(([name, agent]) => [name, isBuiltInBrowser(agent)]),
    );
  const all = (agents: Record<string, string>, answer: boolean) =>
    Object.fromEntries(Object.keys(agents).map((name) => [name, answer]));
  expect(found(builtIn)).toEqual(all(builtIn, true));
  expect(found(ordinary)).toEqual(all(ordinary, false));
});
