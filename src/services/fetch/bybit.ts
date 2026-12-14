import axios from "axios";
import { chromium, Browser, Page } from "playwright";

// Bybit TradFi USDKRW+ 호가 (bid: Sell, ask: Buy)
export interface BybitForexPrice {
  sell: number;
  buy: number;
}

const SKIP_PLAYWRIGHT = process.env.SKIP_PLAYWRIGHT === "true";
const BYBIT_TRADFI_URL = "https://www.bybit.com/trade/tradfi/USDKRW+";
const BYBIT_SYMBOL_LIST_URL = "https://www.bybit.com/x-api/fapi/copymt5/public/v1/gdfx/symbol/list";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

// Symbol Details 패널의 "Bid/Ask price" 행 값 셀 (예: "1,311.44/1,311.76")
const QUOTE_SELECTOR =
  '.tradfi-symbol-details div:has(> .tradfi-symbol-details-text:text-is("Bid/Ask price")) > span:last-child';

export function parseBidAskText(text: string | null): BybitForexPrice | null {
  const match = text?.trim().match(/^([\d,]+\.\d+)\s*\/\s*([\d,]+\.\d+)$/);
  if (!match) return null;

  const sell = parseFloat(match[1].replace(/,/g, ""));
  const buy = parseFloat(match[2].replace(/,/g, ""));
  return { sell, buy };
}

// REST API 방식 (실시간 아님)
export async function fetchBybitUsdKrwApi(): Promise<BybitForexPrice | null> {
  try {
    const response = await axios.get(BYBIT_SYMBOL_LIST_URL, {
      headers: {
        // 전체 Chrome UA를 보내면 akamai 가 403 으로 차단한다
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
        Accept: "application/json",
        Referer: BYBIT_TRADFI_URL,
      },
      timeout: 5000,
    });

    const forexList = response.data?.result?.list?.Forex?.value;
    if (!Array.isArray(forexList)) {
      console.error("bybit api: invalid response structure");
      return null;
    }

    const usdkrw = forexList.find((s: any) => s.symbol === "USDKRW+");
    const sell = parseFloat(usdkrw?.bid);
    const buy = parseFloat(usdkrw?.ask);
    if (!(sell > 0) || !(buy > 0)) {
      console.error("bybit api: USDKRW+ bid/ask not found");
      return null;
    }

    return { sell, buy };
  } catch (e: any) {
    console.error("bybit api fetch failed:", e.message);
    return null;
  }
}

let browser: Browser | null = null;
let page: Page | null = null;
let initPromise: Promise<Page | null> | null = null;

async function openBybitPage(): Promise<Page | null> {
  try {
    console.log("bybit browser: initializing...");
    // headless 모드에서는 akamai 가 bot 으로 탐지하여 접근 불가능
    browser = await chromium.launch({
      headless: false,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
        "--no-sandbox",
      ],
    });
    const context = await browser.newContext({
      userAgent: USER_AGENT,
      viewport: { width: 1920, height: 1080 },
      locale: "en-US",
    });
    const newPage = await context.newPage();

    let retries = 3;
    while (retries > 0) {
      try {
        await newPage.goto(BYBIT_TRADFI_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
        break;
      } catch (e) {
        retries--;
        if (retries === 0) throw e;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    // 팝업 닫기 (있는 경우)
    await newPage.waitForTimeout(3000);
    const closeButtons = await newPage.$$(
      '[aria-label="Close"], [class*="close"], [class*="Close"], button:has-text("×"), button:has-text("Got it"), button:has-text("OK")',
    );
    for (const btn of closeButtons) {
      await btn.click().catch(() => {});
      await newPage.waitForTimeout(500);
    }

    await newPage.waitForSelector(QUOTE_SELECTOR, { timeout: 15000 });
    await newPage.waitForTimeout(2000);
    console.log("bybit browser: ready");
    page = newPage;
    return page;
  } catch (e: any) {
    console.error("bybit browser init failed:", e.message);
    await closeBybitBrowser();
    return null;
  }
}

function initBybitBrowser(): Promise<Page | null> {
  if (page) return Promise.resolve(page);
  if (!initPromise) {
    initPromise = openBybitPage().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

export async function closeBybitBrowser(): Promise<void> {
  const b = browser;
  page = null;
  browser = null;
  if (b) await b.close().catch(() => {});
}

// Playwright 스크래핑 방식 (실시간)
export async function fetchBybitUsdKrwPlaywright(): Promise<BybitForexPrice | null> {
  try {
    const p = await initBybitBrowser();
    if (!p) return null;

    const quoteText = await p.textContent(QUOTE_SELECTOR, { timeout: 5000 }).catch(() => null);
    const price = parseBidAskText(quoteText);
    if (!price) {
      console.error("bybit scrape: bid/ask not found");
      return null;
    }
    return price;
  } catch (e: any) {
    console.error("bybit scrape failed:", e.message);
    await closeBybitBrowser();
    return null;
  }
}

// 김프 계산용 USD/KRW 환율 (bid/ask 중간값)
export async function fetchBybitUsdKrw(): Promise<number | null> {
  const price = SKIP_PLAYWRIGHT ? await fetchBybitUsdKrwApi() : await fetchBybitUsdKrwPlaywright();
  return price ? (price.sell + price.buy) / 2 : null;
}
