import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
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
