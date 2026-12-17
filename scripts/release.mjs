// Publishes a Limbar version from this PC: `npm run release` (next patch) or `npm run release 1.5.0`.
//
// 1. Sets the version everywhere it lives, commits it and tags it v<version>; pushes the branch and the tag.
// 2. Builds the installer, signed with the private key in ~/.tauri/limbar.key (the public half is
//    tauri.conf.json → plugins.updater.pubkey). Without that key no installed Limbar accepts the update.
// 3. Writes latest.json and publishes installer, signature and latest.json as a GitHub release of the fork,
//    the release the installed apps read (plugins.updater.endpoints).
//
// Needs a clean working tree and `gh` signed in with access to the repository.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const REPO = "Adaptaweb/limbar";
const KEY = join(homedir(), ".tauri", "limbar.key");

// Only npx is a script on Windows (npx.cmd) and needs a shell; no argument given to it holds a space or a quote.
const shell = (cmd) => process.platform === "win32" && cmd === "npx";
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", shell: shell(cmd), ...opts });
const out = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", shell: shell(cmd) }).trim();
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!existsSync(KEY)) fail(`The signing key ${KEY} is missing: without it installed copies cannot verify the update.`);
if (out("git", ["status", "--porcelain", "--untracked-files=no"])) fail("The working tree has uncommitted changes: commit or stash them first.");

const current = JSON.parse(readFileSync("package.json", "utf8")).version;
const next = (() => {
  const [a, b, c] = current.split(".").map(Number);
  return `${a}.${b}.${c + 1}`;
})();
const version = process.argv[2] ?? next;
if (!/^\d+\.\d+\.\d+$/.test(version)) fail("Usage: npm run release [major.minor.patch]");
const newer = (x, y) => {
  const [p, q] = [x, y].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] > q[i];
  return false;
};
if (!newer(version, current)) fail(`${version} is not newer than ${current}: installed copies would not take it.`);
const tag = `v${version}`;
if (out("git", ["tag", "--list", tag])) fail(`The tag ${tag} exists already.`);

// 1. The version, committed and tagged.
const edit = (path, pattern, replacement) => {
  const text = readFileSync(path, "utf8");
  if (!pattern.test(text)) throw new Error(`No version found in ${path}`);
  writeFileSync(path, text.replace(pattern, replacement));
};
edit("package.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
edit("src-tauri/tauri.conf.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
edit("package-lock.json", /("name":\s*"crest",\s*"version":\s*")[^"]+(")/g, `$1${version}$2`);
edit("src-tauri/Cargo.toml", /^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`);
edit("src-tauri/Cargo.lock", /(name = "crest"\r?\nversion = ")[^"]+(")/, `$1${version}$2`);
run("git", ["commit", "-am", `Limbar ${version}`]);
run("git", ["tag", tag]);
const branch = out("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
run("git", ["push", "origin", branch, tag]);

// 2. The signed installer. The updater's files only on a release: an ordinary build has no key to sign them with.
const work = join(tmpdir(), `limbar-release-${version}`);
mkdirSync(work, { recursive: true });
writeFileSync(join(work, "updater.json"), JSON.stringify({ bundle: { createUpdaterArtifacts: true } }));
const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(KEY, "utf8"), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" };
run("npx", ["tauri", "build", "--config", join(work, "updater.json")], { env });
const dir = "src-tauri/target/release/bundle/nsis";
const setup = `Limbar_${version}_x64-setup.exe`;
if (!existsSync(join(dir, setup)) || !existsSync(join(dir, `${setup}.sig`))) fail(`${setup} or its .sig is missing in ${dir}.`);

// 3. latest.json and the release.
const url = `https://github.com/${REPO}/releases/download/${tag}/${setup}`;
const entry = { signature: readFileSync(join(dir, `${setup}.sig`), "utf8").trim(), url };
const notes = process.env.RELEASE_NOTES ?? `Limbar ${version}`;
const latest = { version, notes, pub_date: new Date().toISOString(), platforms: { "windows-x86_64": entry, "windows-x86_64-nsis": entry } };
writeFileSync(join(work, "notes.md"), notes);
writeFileSync(join(work, "latest.json"), JSON.stringify(latest, null, 2));
run("gh", ["release", "create", tag, join(dir, setup), join(dir, `${setup}.sig`), join(work, "latest.json"), "--repo", REPO, "--title", `Limbar ${version}`, "--notes-file", join(work, "notes.md"), "--verify-tag", "--latest"]);
console.log(`Limbar ${version} is published: installed copies pick it up on their next check.`);
