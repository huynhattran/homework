import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const projectId = "eduquiz-bef6d";
const adminApp = initializeApp({ projectId }, "browser-auth-e2e");
const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp);
const password = "E2E-only-Password-9381";
const users = [
  { email: "e2e-admin@example.test", role: "admin", name: "E2E Admin" },
  { email: "e2e-student@example.test", role: "student", name: "E2E Student" },
];

for (const user of users) {
  const record = await adminAuth.createUser({ email: user.email, password });
  await adminDb.collection("users").doc(record.uid).set({
    username: user.email.split("@")[0],
    name: user.name,
    role: user.role,
    status: "active",
  });
}

const html = await readFile(new URL("../../index.html", import.meta.url));
const server = createServer((req, res) => {
  if (req.url !== "/" && !req.url.startsWith("/?")) {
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
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const response = await page.goto(`http://127.0.0.1:${address.port}/?firebaseEmulator=1`, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200);
  await page.getByRole("heading", { name: "EduQuiz Pro" }).waitFor();
  await page.getByRole("button", { name: /Quản Trị/ }).click();
  await page.locator("#admin-email").fill("e2e-student@example.test");
  await page.locator("#admin-password").fill(password);
  await page.locator("#admin-login-button").click();
  await page.waitForFunction(() =>
    document.querySelector("#admin-login-button")?.textContent?.trim() === "Đăng nhập Admin"
  );
  const roleError = await page.locator(".bg-rose-50").allTextContents();
  assert.match(roleError.join(" "), /hồ sơ|quyền Admin|bị khóa/i,
    "student profile must be rejected by the Admin login flow");
  assert.equal(await page.evaluate(() => firebase.auth().currentUser === null), true,
    "role mismatch must sign out the authenticated Firebase user");

  await page.locator("#admin-email").fill("e2e-admin@example.test");
  await page.locator("#admin-password").fill(password);
  await page.locator("#admin-login-button").click();
  await page.getByText("Đăng nhập Firebase Authentication thành công.").waitFor();
  assert.equal(await page.evaluate(() => firebase.auth().currentUser?.email), "e2e-admin@example.test");
  assert.deepEqual(pageErrors, [], "browser must not report uncaught JavaScript errors");
  console.log("Firebase Auth + Firestore Emulator browser E2E passed: rejected role signs out; active Admin profile signs in.");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await adminApp.delete();
}
