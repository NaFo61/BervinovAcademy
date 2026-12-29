import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const dist = path.join(root, "dist");
const cssFile = path.join(root, "tailwind.css");
const cssOnly = process.argv.includes("--css-only");
const enableWhiteboard = process.env.ENABLE_WHITEBOARD !== "false";

const cssBin = process.platform === "win32" ? "npx.cmd" : "npx";
const css = spawnSync(
  cssBin,
  [
    "--yes",
    "tailwindcss@3.4.17",
    "-i",
    "./src/tailwind-input.css",
    "-o",
    "./tailwind.css",
    "--minify",
  ],
  {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);
if (css.status === 0) {
  if (!fs.readFileSync(cssFile, "utf8").endsWith("\n")) {
    fs.appendFileSync(cssFile, "\n");
  }
} else if (cssOnly || !fs.existsSync(cssFile)) {
  console.error("Tailwind CSS build failed");
  process.exit(css.status ?? 1);
} else {
  console.warn("Tailwind CLI unavailable; using committed tailwind.css");
}

if (cssOnly) process.exit(0);

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const copy = (from, to) => {
  const absFrom = path.join(root, from);
  if (!fs.existsSync(absFrom)) return;
  const absTo = path.join(dist, to);
  const st = fs.statSync(absFrom);
  if (st.isDirectory()) {
    fs.cpSync(absFrom, absTo, { recursive: true });
  } else {
    fs.copyFileSync(absFrom, absTo);
  }
};

copy("index.html", "index.html");
copy("favicon.ico", "favicon.ico");
copy("tailwind.css", "tailwind.css");
copy("ice-workspace.css", "ice-workspace.css");
copy("src", "src");
copy("vendor", "vendor");
copy("public", "public");
copy("icons", "icons");
copy("img", "img");
copy("sw.js", "sw.js");

// Keep the development page runnable from source. Production runs the same
// classic scripts in document order, with JSX compiled before deployment.
const babelPath = path.join(root, "vendor/babel/7.29.0/babel.min.js");
const sandbox = {};
runInNewContext(fs.readFileSync(babelPath, "utf8"), sandbox, {
  filename: babelPath,
});
const indexPath = path.join(dist, "index.html");
const index = fs.readFileSync(indexPath, "utf8");
const scripts = index.replace(
  /<script type="text\/babel" src="(src\/[\w-]+\.jsx)(?:\?[^"]*)?"><\/script>/g,
  (_, source) => {
    const code = fs.readFileSync(path.join(root, source), "utf8");
    const compiled = sandbox.Babel.transform(code, {
      filename: source,
      sourceType: "script",
      presets: ["env", "react"],
      compact: true,
    }).code;
    const hash = createHash("sha256").update(compiled).digest("hex").slice(0, 12);
    const target = source.replace(/\.jsx$/, `.compiled.js?v=${hash}`);
    fs.writeFileSync(path.join(dist, target.split("?")[0]), compiled);
    fs.rmSync(path.join(dist, source));
    return `<script defer src="${target}"></script>`;
  },
);
if (scripts.includes('type="text/babel"')) {
  throw new Error("Uncompiled JSX script in production index");
}
fs.writeFileSync(
  indexPath,
  scripts.replace('<script src="vendor/babel/7.29.0/babel.min.js"></script>\n', ""),
);
fs.rmSync(path.join(dist, "vendor/babel"), { recursive: true, force: true });

if (enableWhiteboard) {
  const whiteboardDir = path.join(root, "whiteboard");
  const whiteboardBuild = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["run", "build"],
    {
      cwd: whiteboardDir,
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (whiteboardBuild.status !== 0) {
    process.exit(whiteboardBuild.status ?? 1);
  }
} else {
  console.log("Whiteboard build skipped (ENABLE_WHITEBOARD=false)");
}
