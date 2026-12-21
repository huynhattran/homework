import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

const marker = "<!-- MAIN APPLICATION JAVASCRIPT -->";
const markerIndex = html.indexOf(marker);
if (markerIndex < 0) throw new Error("Main application script marker was not found.");

const openTag = html.indexOf("<script>", markerIndex);
if (openTag < 0) throw new Error("Main application script tag was not found.");

const sourceStart = openTag + "<script>".length;
const closeTag = html.indexOf("</script>", sourceStart);
if (closeTag < 0) throw new Error("Main application script closing tag was not found.");

const source = html.slice(sourceStart, closeTag);
new vm.Script(source, { filename: "index.html:inline-application" });
process.stdout.write("Inline application JavaScript syntax: OK\n");

// Spark-only release guard: server-backed workflows must remain disabled until
// a trusted, billing-compatible backend is deliberately selected and reviewed.
const serverFlags = [
  "USE_SERVER_ACCOUNT_PROVISIONING",
  "USE_SERVER_QUIZ_FLOW",
  "USE_SERVER_DATA_FLOW",
];

for (const flag of serverFlags) {
  const matches = [...html.matchAll(new RegExp(\`const\\s+\${flag}\\s*=\\s*(true|false)\\s*;\`, "g"))];
  if (matches.length !== 1 || matches[0][1] !== "false") {
    throw new Error(\`\${flag} must be declared exactly once and remain false for Spark-only release.\`);
  }
}
process.stdout.write("Spark-only server feature flags: disabled\n");

// Keep the browser-facing Firestore policy closed: own-profile get only,
// no profile writes/listing, and deny all other documents.
const requiredRuleFragments = [
  "allow get: if request.auth != null && request.auth.uid == uid;",
  "allow list, create, update, delete: if false;",
  "allow read, write: if false;",
];
for (const fragment of requiredRuleFragments) {
  if (!rules.includes(fragment)) {
    throw new Error(\`Firestore Rules are missing required restriction: \${fragment}\`);
  }
}
const allowStatements = rules.match(/\\ballow\\s+(?:[a-z, ]+)\\s*:/g) || [];
if (allowStatements.length !== 3) {
  throw new Error("Unexpected Firestore allow statement detected; review rules before release.");
}
process.stdout.write("Firestore browser access policy: deny-by-default guard OK\n");
