
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const cesiumSource = path.resolve(
  currentDir,
  "../node_modules/cesium/Build/Cesium"
);

const publicDir = path.resolve(currentDir, "../public");
const cesiumDestination = path.join(publicDir, "cesium");

if (!fs.existsSync(cesiumSource)) {
  console.error("Cesium build directory not found:", cesiumSource);
  process.exit(1);
}

fs.mkdirSync(publicDir, { recursive: true });

fs.cpSync(cesiumSource, cesiumDestination, {
  recursive: true,
  force: true,
});

console.log("Cesium static assets copied successfully.");
