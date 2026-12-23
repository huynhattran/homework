import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const html = await readFile(new URL("../../index.html", import.meta.url));
const firebaseBundle = await readFile(new URL("../vendor/firebase-compat.js", import.meta.url));
const server = createServer((req, res) => {
  if (req.url === "/vendor/firebase-compat.js") {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
    res.end(firebaseBundle);
    return;
  }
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
const dataRequests = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  if (/firestore\.googleapis\.com|firebasestorage\.googleapis\.com/.test(request.url())) {
    dataRequests.push(request.url());
  }
});

try {
  const response = await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200, "static app should load");
  await page.getByRole("heading", { name: "EduQuiz Pro" }).waitFor({ state: "visible" });
  assert.match(await page.title(), /EduQuiz Pro/);
  await page.locator("#app-container").waitFor();
  assert.ok((await page.locator("#app-container").innerText()).trim().length > 50, "application must render visible content, not an empty shell");
  assert.equal(await page.locator("#app-startup-fallback").count(), 0, "startup fallback must be replaced after successful app initialization");
  assert.equal(await page.getByRole("button", { name: /Học Sinh/ }).count(), 1, "student sign-in entry should be available");
  assert.equal(await page.getByRole("button", { name: /Giáo Viên/ }).count(), 1, "teacher sign-in entry should be available");
  assert.equal(await page.getByRole("button", { name: /Quản Trị/ }).count(), 1, "admin sign-in entry should be available");
  assert.equal(await page.locator("#app-header").isVisible(), false, "authenticated navigation must remain hidden before sign-in");
  assert.equal(await page.evaluate(() => firebase.app().options.projectId), "eduquiz-bef6d", "Firebase client must target the expected project");
  await page.waitForTimeout(500);
  assert.deepEqual(dataRequests, [], "unauthenticated landing page must not read Firestore or Storage");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.getByRole("heading", { name: "EduQuiz Pro" }).isVisible(), true, "landing page should render on mobile");
  assert.deepEqual(pageErrors, [], "browser must not report uncaught JavaScript errors");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "EduQuiz Pro" }).waitFor({ state: "visible" });
  assert.ok((await page.locator("#app-container").innerText()).trim().length > 50, "application must render after a full page reload");
  console.log("Browser smoke checks passed: visible startup, Firebase project, role entry points, unauthenticated data isolation, desktop/mobile rendering, and reload.");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
