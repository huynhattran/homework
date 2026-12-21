import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const html = await readFile(new URL("../../index.html", import.meta.url));
const server = createServer((req, res) => {
  if (req.url !== "/" && req.url !== "/index.html") {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
const pageErrors = [];
const firestoreRequests = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  if (/firestore\.googleapis\.com|firebasestorage\.googleapis\.com/.test(request.url())) {
    firestoreRequests.push(request.url());
  }
});

try {
  const response = await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200, "static app should load");
  await page.getByRole("heading", { name: "Nền tảng luyện tập trực tuyến" }).waitFor();
  assert.match(await page.title(), /EduQuiz Pro/);
  assert.equal(await page.locator("#app-container form").count(), 0, "holding mode must not expose login forms");
  assert.equal(await page.locator("#app-container input[type=password]").count(), 0, "holding mode must not expose password fields");
  assert.equal(await page.locator("#app-header").isVisible(), false, "authenticated navigation must remain hidden");
  assert.equal(await page.evaluate(() => firebase.app().options.projectId), "eduquiz-bef6d", "Firebase client must target the expected project");
  await page.waitForTimeout(500);
  assert.deepEqual(firestoreRequests, [], "holding mode must not read Firestore or Storage");
  assert.deepEqual(pageErrors, [], "browser must not report uncaught JavaScript errors");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.getByRole("heading", { name: "Nền tảng luyện tập trực tuyến" }).isVisible(), true);
  console.log("Browser smoke checks passed: Firebase config, safe holding mode, no data reads, desktop/mobile rendering.");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
