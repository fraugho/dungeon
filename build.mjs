import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, "dist");

const sdkCandidates = [
  path.join(root, "node_modules", "@evenrealities", "even_hub_sdk", "dist", "index.js"),
  path.join(root, "..", "flash", "node_modules", "@evenrealities", "even_hub_sdk", "dist", "index.js"),
  path.join(root, "..", "tabs", "node_modules", "@evenrealities", "even_hub_sdk", "dist", "index.js"),
];

async function resolveSdkPath() {
  for (const candidate of sdkCandidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {}
  }

  throw new Error(
    "Could not find @evenrealities/even_hub_sdk/dist/index.js in game, ../flash, or ../tabs"
  );
}

await fs.rm(distDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });

const indexPath = path.join(root, "index.html");
const appPath = path.join(root, "app.js");
const indexHtml = await fs.readFile(indexPath, "utf8");
const appCode = await fs.readFile(appPath, "utf8");
const inlineModule = `<script type="module">\n${appCode.replace(/<\/script>/gi, "<\\/script>")}\n</script>`;
const packagedHtml = indexHtml.replace(
  '<script type="module" src="./app.js"></script>',
  inlineModule
);

if (packagedHtml === indexHtml) {
  throw new Error("Could not find app.js module tag in index.html to inline for packaging");
}

await fs.writeFile(path.join(distDir, "index.html"), packagedHtml);
await fs.copyFile(await resolveSdkPath(), path.join(distDir, "sdk.js"));

console.log("[build] wrote dist/index.html and dist/sdk.js");
