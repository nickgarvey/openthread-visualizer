import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";

const BASE_URL = "http://localhost:3000";

let browser: Browser;
let page: Page;

async function visible(page: Page, text: string): Promise<boolean> {
  return (await page.getByText(text).count()) > 0;
}

describe("Docker container", () => {
  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  }, 15000);

  afterAll(async () => {
    await browser?.close();
  });

  it("serves the page", async () => {
    await page.goto(BASE_URL);
    const title = await page.locator("h1").textContent();
    expect(title).toContain("OpenThread Visualizer");
  }, 10000);

  it("fetches network data", async () => {
    await page.goto(BASE_URL);
    const btn = page.locator("button").first();
    const btnText = await btn.textContent();
    if (btnText?.includes("Refresh")) await btn.click();

    await page.getByText("ha-thread-5507").waitFor({ timeout: 90000 });
    expect(await visible(page, "ha-thread-5507")).toBe(true);
  }, 120000);

  it("shows device names from Home Assistant", async () => {
    const names = ["Nerd Room Light", "Bedroom Light", "Border Router", "Living Room Light", "Office Light"];
    let matched = 0;
    for (const name of names) {
      if (await visible(page, name)) matched++;
    }
    expect(matched).toBeGreaterThanOrEqual(2);
  });

  it("shows link quality data", async () => {
    const tableText = await page.locator("table").textContent() ?? "";
    expect(tableText).toMatch(/[1-9]\//);
  });

  it("shows MAC error data with non-zero values", async () => {
    const tableText = await page.locator("table").textContent() ?? "";
    const macErrPattern = /(\d+)\s*\/\s*(\d+)/g;
    let hasNonZeroErrors = false;
    let match;
    while ((match = macErrPattern.exec(tableText)) !== null) {
      if (parseInt(match[1]) > 10 || parseInt(match[2]) > 10) {
        hasNonZeroErrors = true;
        break;
      }
    }
    expect(hasNonZeroErrors).toBe(true);
  });

  it("shows route path finder with device dropdowns", async () => {
    const pathBar = page.locator("#path-bar");
    expect(await pathBar.isVisible()).toBe(true);
    const fromOptions = await page.locator("#path-from option").count();
    expect(fromOptions).toBeGreaterThanOrEqual(2);
  });

  it("finds a route path between two devices", async () => {
    const fromSel = page.locator("#path-from");
    const toSel = page.locator("#path-to");

    // Pick first and last options (different devices)
    const options = await fromSel.locator("option").allTextContents();
    await fromSel.selectOption({ index: 0 });
    await toSel.selectOption({ index: options.length - 1 });

    await page.locator("#path-find").click();
    const info = page.locator("#path-info");
    const text = await info.textContent();
    // Should show hop count or "No path found"
    expect(text).toMatch(/hop|No path/);
  });

  it("takes a screenshot", async () => {
    await page.screenshot({ path: "/tmp/ot-docker.png", fullPage: true });
  });
});
