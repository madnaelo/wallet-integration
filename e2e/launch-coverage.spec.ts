import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`launch coverage and public navigation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/growth/events", route => route.fulfill({ status: 204 }));
    await page.route("**/backend/**", route => route.fulfill({ status: 200, json: {} }));
    await page.route("**/api/tokens**", route => route.fulfill({ status: 200, json: { tokens: [] } }));
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Available Swaps and Costs" })).toBeVisible();
    await expect(page.getByText("Live swap quotes currently use 0x", { exact: false })).toContainText("Cross-network, native Bitcoin and Solana swaps are currently unavailable");
    await expect(page.getByText("A signed limit order can execute later", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore Market Radar", exact: true })).toHaveAttribute("href", "/market-radar");
    await expect(page.getByRole("link", { name: "Read fees and risks", exact: true })).toHaveCSS("color", "rgb(142, 216, 255)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`launch-home-${width}.png`), fullPage: true });
    for (const path of ["/", "/business", "/market-radar", "/swap"]) {
      await page.goto(path);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path === "/" ? "/?" : path}$`));
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /og-image\.png$/);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    }
    await page.goto("/business");
    await expect(page.getByText("This deployment offers supported same-network swaps", { exact: false })).toContainText("live routing is disabled");
    await page.goto("/demo");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });
}
