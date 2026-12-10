// Fork distribution: the tarball bundles a prebuilt binary instead of
// downloading one at install time. Verify it exists for this platform.
const fs = require("node:fs");
const path = require("node:path");

const binary = path.join(__dirname, "..", "prebuilds", "node", "realm.node");
if (!fs.existsSync(binary)) {
  console.warn(
    `realm-hardened: no prebuilt binary bundled for ${process.platform}/${process.arch} — ` +
    `this tarball ships binaries for the build platform only`
  );
}
