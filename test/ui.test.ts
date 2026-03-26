import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { type ChildProcess, spawn } from "child_process";
import { resolve } from "path";

const PORT = 3099;
const BASE_URL = `http://localhost:${PORT}`;

/** Read HA_TOKEN from sops-encrypted secrets.yaml if not in env */
function getHaToken(): string {
  if (process.env.HA_TOKEN) return process.env.HA_TOKEN;
  try {
    const { execSync } = require("child_process");
    return execSync('sops -d --extract \'["ha_token"]\' secrets.yaml', {
      encoding: "utf-8",
      cwd: resolve(__dirname, ".."),
    }).trim();
  } catch {
    return "";
  }
}

let browser: Browser;
let page: Page;
let serverProcess: ChildProcess;

function startServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    serverProcess = spawn("npx", ["tsx", "src/server.ts"], {
      env: { ...process.env, PORT: String(PORT), HA_TOKEN: getHaToken() },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timeout = setTimeout(() => reject(new Error("Server start timeout")), 15000);
    serverProcess.stdout?.on("data", (data: Buffer) => {
      if (data.toString().includes("running on")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    serverProcess.stderr?.on("data", () => {});
    serverProcess.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function visible(page: Page, text: string): Promise<boolean> {
  return (await page.getByText(text).count()) > 0;
}

describe("UI", () => {
  beforeAll(async () => {
    await startServer();
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  }, 30000);

  afterAll(async () => {
    await browser?.close();
    serverProcess?.kill();
  });

  it("loads the page with title and refresh button", async () => {
    await page.goto(BASE_URL);
    const title = await page.locator("h1").textContent();
    expect(title).toContain("OpenThread Visualizer");
    const btn = await page.locator("button").first().textContent();
    expect(btn).toMatch(/Refresh|Loading/);
  }, 10000);

  it("fetches and displays network data after refresh", async () => {
    await page.goto(BASE_URL);
    const btn = page.locator("button").first();
    const btnText = await btn.textContent();
    if (btnText?.includes("Refresh")) {
      await btn.click();
    }

    // Wait for data to load (beta OTBR flow takes ~35s)
    await page.getByText("ha-thread-5507").waitFor({ timeout: 90000 });

    expect(await visible(page, "ha-thread-5507")).toBe(true);
    expect(await visible(page, "0x5507")).toBe(true);
  }, 120000);

  it("shows the graph canvas with content", async () => {
    const canvas = page.locator("canvas");
    expect(await canvas.count()).toBeGreaterThan(0);
    const box = await canvas.first().boundingBox();
    expect(box).toBeTruthy();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);
  });

  it("displays device rows in the table", async () => {
    const rows = page.locator("table tr");
    const rowCount = await rows.count();
    // Header + at least 5 device rows
    expect(rowCount).toBeGreaterThanOrEqual(6);
  });

  it("shows device names from Home Assistant", async () => {
    const knownDevices = ["Nerd Room Light", "Bedroom Light", "Border Router", "Living Room Light", "Office Light"];
    let matched = 0;
    for (const name of knownDevices) {
      if (await visible(page, name)) matched++;
    }
    // Border Router is always labeled; matter pings may miss some HA devices
    expect(matched).toBeGreaterThanOrEqual(2);
  });

  it("shows correct roles", async () => {
    expect(await visible(page, "leader")).toBe(true);
    expect(await visible(page, "router")).toBe(true);
  });

  it("has tooltips on table headers", async () => {
    const tooltipCount = await page.locator("th[title], th [title]").count();
    expect(tooltipCount).toBeGreaterThan(3);
  });

  it("shows link quality data", async () => {
    const tableText = await page.locator("table").textContent() ?? "";
    // LQ values appear as "X/Y/Z"; at least some device should have non-zero LQ
    expect(tableText).toMatch(/[1-9]\//);
  });

  it("shows MAC error data with non-zero values", async () => {
    expect(await visible(page, "MAC Err")).toBe(true);
    const tableText = await page.locator("table").textContent() ?? "";
    // MAC errors should show actual numbers, not all zeros
    // At least one device should have non-zero error counts
    const macErrPattern = /(\d+)\s*\/\s*(\d+)/g;
    let hasNonZeroErrors = false;
    let match;
    while ((match = macErrPattern.exec(tableText)) !== null) {
      const inErr = parseInt(match[1]);
      const outErr = parseInt(match[2]);
      if (inErr > 10 || outErr > 10) {
        hasNonZeroErrors = true;
        break;
      }
    }
    expect(hasNonZeroErrors).toBe(true);
  });

  it("shows manufacturer and model info", async () => {
    // At least one device should show manufacturer/model from HA
    const cellTexts = await page.locator("table td").allTextContents();
    const hasManufacturer = cellTexts.some(t => t.includes("Aqara") || t.includes("Espressif"));
    expect(hasManufacturer).toBe(true);
  });

  it("refresh button restores after loading", async () => {
    const btn = await page.locator("button").first().textContent();
    expect(btn).toContain("Refresh");
  });

  it("takes a final screenshot", async () => {
    await page.screenshot({ path: "/tmp/ot-visualizer.png", fullPage: true });
  });
});
