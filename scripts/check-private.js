#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-var-requires */
// Stops private details reaching the public repo.
//
//   npm run check:private                  scan every commit in the history and the working tree
//   node scripts/check-private.js --push   (run by .githooks/pre-push) scan only what is being pushed
//
// What counts as private comes from files that are never committed:
//   config/private-terms.txt  names, account numbers, addresses and so on. One per line.
//                             A line like /regex/ is a pattern. # starts a comment.
//   .env and .env.local       the value of every key, token, secret or password
// plus built-in patterns for API keys, private keys, AWS ARNs, UK mobile numbers, IP and email
// addresses, and a list of files that must never be committed. Commit author and committer emails
// are checked too. The report names the rule, never the value.

const { execFileSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const ZERO = /^0+$/;
const TERMS_FILE = "config/private-terms.txt";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (s) => new RegExp(`(?<![A-Za-z0-9])${escape(s).replace(/\s+/g, "\\s+")}(?![A-Za-z0-9])`, "i");

// Paths that must never be committed, whatever they contain.
const FORBIDDEN_PATHS = [
  /(^|\/)\.env$/, /(^|\/)\.env\.(?!example$)[^/]+$/, /^config\/private-terms\.txt$/,
  /^data\//, /^private\//, /\.(db|sqlite|sqlite3|log|enc|pem|key|p12)$/, /^\.claude\//, /(^|\/)\.DS_Store$/,
];

// Shapes of secrets and contact details. Safe placeholders used in examples are allowed.
const BUILT_IN = [
  { label: "private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "Anthropic API key", re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { label: "OpenAI-style API key", re: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/ },
  { label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}|\bAQ\.[A-Za-z0-9_-]{30,}/ },
  { label: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/ },
  { label: "AWS access key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "AWS ARN with an account number", re: /arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{12}/ },
  { label: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { label: "UK mobile number", re: /(?<![0-9])(?:\+?44\s?|0)7\d{3}\s?\d{6}(?![0-9])/, allow: /(?:\+?44\s?|0)7(?:700\s?900|000\s?000)/ },
  { label: "IP address", re: /(?<![0-9.])(?:\d{1,3}\.){3}\d{1,3}(?![0-9.])/, allow: /^(?:127\.|0\.0\.0\.0|10\.|192\.168\.|255\.|1\.1\.1\.1|8\.8\.|1\.2\.3\.4$|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/ },
  {
    label: "email address",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/,
    allow: /@(?:example\.(?:com|org|net)|[a-z0-9-]+\.example|anthropic\.com|users\.noreply\.github\.com|github\.com|test\..+|.+\.test)$|^git@/i,
  },
];

// The private words and values, built from the gitignored files. Labels never include the value.
function privateRules(root = ROOT) {
  const rules = [];
  const add = (value, label, re) => {
    if (value.trim().length < 3) return;
    rules.push({ label, re: re ?? word(value.trim()) });
  };

  const termsFile = path.join(root, TERMS_FILE);
  if (existsSync(termsFile)) {
    readFileSync(termsFile, "utf8").split("\n").forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith("#")) return;
      const m = line.match(/^\/(.+)\/([a-z]*)$/);
      add(line, `private-terms.txt line ${i + 1}`, m ? new RegExp(m[1], m[2].replace("g", "") || "i") : undefined);
    });
  }

  for (const name of [".env", ".env.local"]) {
    const envFile = path.join(root, name);
    if (!existsSync(envFile)) continue;
    for (const raw of readFileSync(envFile, "utf8").split("\n")) {
      const m = raw.match(/^\s*([A-Z0-9_]+)\s*=\s*["']?(.*?)["']?\s*$/);
      if (!m || !/KEY|TOKEN|SECRET|PASSWORD|PASS|PHONE|NUMBER|EMAIL|_ID$|_BACKUP$/.test(m[1])) continue;
      if (m[2].length >= 8) add(m[2], `the value of ${m[1]} in ${name}`, new RegExp(escape(m[2])));
    }
  }
  return rules;
}

// Check one line of text. Returns the labels of every rule it breaks.
function scanLine(line, rules) {
  const hits = [];
  for (const rule of rules) {
    const m = line.match(rule.re);
    if (!m) continue;
    if (rule.allow && rule.allow.test(m[0])) continue;
    hits.push(rule.label);
  }
  return hits;
}

const forbiddenPath = (file) => FORBIDDEN_PATHS.some((re) => re.test(file));

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

// Every commit in the given rev-list arguments: who made it, its message, its files and added lines.
function scanCommits(revArgs, rules, findings) {
  const shas = git("rev-list", ...revArgs).split("\n").filter(Boolean);
  for (const sha of shas) {
    const short = sha.slice(0, 7);
    const [authorEmail, committerEmail, ...message] = git("log", "-1", "--format=%ae%n%ce%n%B", sha).split("\n");
    for (const [role, value] of [["author", authorEmail], ["committer", committerEmail]]) {
      for (const label of scanLine(value, rules)) findings.push(`${short} ${role} email: ${label}`);
    }
    for (const line of message) {
      for (const label of scanLine(line, rules)) findings.push(`${short} commit message: ${label}`);
    }
    const diff = git("show", "--format=", "--no-color", "--unified=0", "--no-renames", "--diff-filter=AMR", sha);
    let file = null;
    let lineNo = 0;
    for (const line of diff.split("\n")) {
      if (line.startsWith("+++ ")) {
        file = line.slice(4).replace(/^b\//, "");
        if (file !== "/dev/null" && forbiddenPath(file)) findings.push(`${short} ${file}: this file must never be committed`);
        continue;
      }
      const hunk = line.match(/^@@ -\S+ \+(\d+)/);
      if (hunk) { lineNo = Number(hunk[1]); continue; }
      if (line.startsWith("+") && file && file !== "package-lock.json") {
        for (const label of scanLine(line.slice(1), rules)) findings.push(`${short} ${file}:${lineNo}: ${label}`);
        lineNo++;
      }
    }
  }
  return shas.length;
}

// The files as they are now, committed or not (ignored files excluded).
function scanWorkingTree(rules, findings) {
  const files = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean);
  for (const file of files) {
    if (forbiddenPath(file)) { findings.push(`working tree ${file}: this file must never be committed (add it to .gitignore)`); continue; }
    if (file === "package-lock.json" || !existsSync(path.join(ROOT, file))) continue;
    const text = readFileSync(path.join(ROOT, file), "utf8");
    if (text.includes("\u0000")) continue;
    text.split("\n").forEach((line, i) => {
      for (const label of scanLine(line, rules)) findings.push(`working tree ${file}:${i + 1}: ${label}`);
    });
  }
}

// git passes "<local ref> <local sha> <remote ref> <remote sha>" lines on stdin to a pre-push hook.
// A new branch is checked from where it leaves what that remote already has.
function pushRanges(stdin, remote) {
  const ranges = [];
  for (const line of stdin.split("\n").filter(Boolean)) {
    const [, localSha, , remoteSha] = line.split(" ");
    if (ZERO.test(localSha)) continue; // deleting a branch
    ranges.push(ZERO.test(remoteSha) ? [localSha, "--not", remote ? `--remotes=${remote}` : "--remotes"] : [`${remoteSha}..${localSha}`]);
  }
  return ranges;
}

function main() {
  const pushMode = process.argv.includes("--push");
  const rules = [...BUILT_IN, ...privateRules()];
  const findings = [];

  let scanned;
  if (pushMode) {
    const remote = process.argv[process.argv.indexOf("--push") + 1];
    const ranges = pushRanges(readFileSync(0, "utf8"), remote && !remote.startsWith("-") ? remote : null);
    scanned = ranges.reduce((n, r) => n + scanCommits(r, rules, findings), 0);
  } else {
    scanned = scanCommits(["--all"], rules, findings);
    scanWorkingTree(rules, findings);
  }

  const unique = [...new Set(findings)];
  if (!existsSync(path.join(ROOT, TERMS_FILE))) console.error(`check-private: ${TERMS_FILE} not found, so your private terms are not being checked.`);
  if (!unique.length) {
    console.log(`check-private: nothing private found in ${scanned} commit(s)${pushMode ? " being pushed" : " and the working tree"}.`);
    return;
  }
  console.error(`\ncheck-private: found ${unique.length} private item(s)${pushMode ? " in what you are pushing" : ""}:\n`);
  for (const f of unique.slice(0, 200)) console.error(`  ${f}`);
  if (unique.length > 200) console.error(`  ... and ${unique.length - 200} more`);
  console.error(pushMode
    ? "\nPush stopped. Remove these (amend or rewrite the commits), then push again.\n"
    : "\nRemove these before pushing.\n");
  process.exit(1);
}

main();
