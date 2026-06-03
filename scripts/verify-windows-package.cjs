const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const releaseDir = path.join(root, "release");
const unpackedDir = path.join(releaseDir, "win-unpacked");
const resourcesDir = path.join(unpackedDir, "resources");
const unpackedAsarDir = path.join(resourcesDir, "app.asar.unpacked");
const pkg = require(path.join(root, "package.json"));

const requiredFiles = [
  path.join(resourcesDir, "app.asar"),
  path.join(unpackedAsarDir, "node_modules", "@img", "sharp-win32-x64", "lib", "sharp-win32-x64.node"),
  path.join(unpackedAsarDir, "node_modules", "@img", "sharp-win32-x64", "lib", "libvips-42.dll"),
  path.join(unpackedAsarDir, "node_modules", "@img", "sharp-win32-x64", "lib", "libvips-cpp.dll")
];

function fail(message) {
  console.error(`Windows package smoke check failed: ${message}`);
  process.exitCode = 1;
}

function assertFile(filePath) {
  if (!fs.existsSync(filePath)) {
    fail(`missing ${path.relative(root, filePath)}`);
    return;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    fail(`empty or invalid file ${path.relative(root, filePath)}`);
  }
}

for (const filePath of requiredFiles) {
  assertFile(filePath);
}

if (pkg.build?.appId !== "com.invoiceworkflow.hebrew") {
  fail(`unexpected appId ${pkg.build?.appId ?? "(missing)"}`);
}

const installerPattern = new RegExp(`Setup ${pkg.version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.exe$`);
const releaseFiles = fs.existsSync(releaseDir) ? fs.readdirSync(releaseDir) : [];
const installer = releaseFiles.find((fileName) => installerPattern.test(fileName));
const blockmap = installer ? `${installer}.blockmap` : undefined;

if (!installer) {
  fail(`missing versioned installer for ${pkg.version}`);
} else {
  assertFile(path.join(releaseDir, installer));
}

if (!blockmap || !releaseFiles.includes(blockmap)) {
  fail(`missing blockmap for ${installer ?? `version ${pkg.version}`}`);
} else {
  assertFile(path.join(releaseDir, blockmap));
}

if (process.exitCode) {
  process.exit();
}

console.log(`Windows package smoke check passed for ${installer}`);
