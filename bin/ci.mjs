#!/usr/bin/env node

// src/cli.ts
import { readFileSync as readFileSync6 } from "node:fs";
import { parseArgs } from "node:util";

// src/gh.ts
import { appendFileSync } from "node:fs";
function ghOutput(pairs) {
  const p = process.env.GITHUB_OUTPUT;
  if (p === void 0 || p === "") return;
  appendFileSync(p, Object.entries(pairs).map(([k, v]) => `${k}=${v}
`).join(""));
}
function appendSummary(md) {
  const p = process.env.GITHUB_STEP_SUMMARY;
  if (p === void 0 || p === "") return;
  appendFileSync(p, `${md}
`);
}
function escapeData(s) {
  return s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}
function escapeProp(s) {
  return escapeData(s).replaceAll(":", "%3A").replaceAll(",", "%2C");
}
function escapeSummaryText(s) {
  return s.replace(/[\\`*_{}[\]()#+\-!|<>&~]/g, (ch) => `\\${ch}`).replace(/^(\d{1,9})\./, "$1\\.");
}
function runUrl() {
  const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
  return `${server}/${process.env.GITHUB_REPOSITORY ?? ""}/actions/runs/${process.env.GITHUB_RUN_ID ?? ""}`;
}

// src/annotate.ts
var GATE_ORDER = ["integrity", "types", "tests", "typetests", "lint", "structure"];
var GATE_NAMES = {
  integrity: "Setup check",
  types: "Type check",
  tests: "Tests",
  typetests: "Type tests",
  lint: "Style check",
  structure: "Structure check"
};
var ANNOTATION_CAP = 10;
function isVerifyFinding(finding) {
  return finding.file !== void 0 && finding.file.startsWith("verify/");
}
function annotationLine(finding, exerciseId) {
  if (finding.file !== void 0 && !isVerifyFinding(finding) && finding.line !== void 0 && finding.column !== void 0) {
    const file = `exercises/${exerciseId}/${finding.file}`;
    const message = finding.hint !== void 0 ? `${finding.message}
Hint: ${finding.hint}` : finding.message;
    return `::error file=${escapeProp(file)},line=${finding.line},col=${finding.column}::${escapeData(message)}`;
  }
  return `::error::${escapeData(finding.message)}`;
}
function annotationLines(verdict, exerciseId) {
  const lines = [];
  for (const gateId of GATE_ORDER) {
    const gate = verdict.gates.find((g) => g.id === gateId);
    if (gate === void 0) continue;
    for (const finding of gate.findings) {
      if (lines.length >= ANNOTATION_CAP) return lines;
      lines.push(annotationLine(finding, exerciseId));
    }
  }
  return lines;
}
function summaryHeadline(verdict) {
  if (verdict.overall === "pass") return "Everything passed";
  if (verdict.overall === "fail") {
    for (const gateId of GATE_ORDER) {
      const gate = verdict.gates.find((g) => g.id === gateId);
      if (gate !== void 0 && gate.status === "fail") {
        const n = gate.findings.length;
        return `${GATE_NAMES[gateId]} found ${n} problem${n === 1 ? "" : "s"}`;
      }
    }
  }
  return "This run could not be graded";
}
function gateRow(verdict, gateId) {
  const gate = verdict.gates.find((g) => g.id === gateId);
  const name = GATE_NAMES[gateId];
  if (gate === void 0) return `| ${name} | \u2014 |`;
  if (gate.status === "skipped") {
    const reason = gate.skipReason !== void 0 ? ` (${gate.skipReason})` : "";
    return `| ${name} | skipped${reason} |`;
  }
  return `| ${name} | ${gate.status} |`;
}
function findingBullet(finding, exerciseId) {
  if (finding.file !== void 0 && !isVerifyFinding(finding)) {
    const loc = finding.line !== void 0 ? `:${finding.line}` : "";
    const hint = finding.hint !== void 0 ? `
  _Hint:_ ${finding.hint}` : "";
    return `\`exercises/${exerciseId}/${finding.file}${loc}\` \u2014 ${finding.message}${hint}`;
  }
  return finding.message;
}
function summaryMarkdown(verdict, exerciseId) {
  const table = ["| Check | Result |", "| --- | --- |", ...GATE_ORDER.map((id) => gateRow(verdict, id))].join("\n");
  const bullets = [];
  const rawBlocks = [];
  for (const gateId of GATE_ORDER) {
    const gate = verdict.gates.find((g) => g.id === gateId);
    if (gate === void 0) continue;
    for (const finding of gate.findings) {
      bullets.push(`- ${findingBullet(finding, exerciseId)}`);
      if (!isVerifyFinding(finding) && finding.raw !== void 0) {
        rawBlocks.push(`\`\`\`
${finding.raw}
\`\`\``);
      }
    }
  }
  const sections = [
    `## ${summaryHeadline(verdict)}`,
    table,
    ["### What the grader found", ...bullets].join("\n")
  ];
  if (rawBlocks.length > 0) {
    sections.push(["<details><summary>Raw tool output</summary>", "", ...rawBlocks, "</details>"].join("\n"));
  }
  return sections.join("\n\n");
}
function summarizeExitCode(verdict) {
  return verdict.overall === "pass" ? 0 : 1;
}

// src/constants.ts
var BACKEND_ORIGIN = true ? "https://training.hammerfist.studio" : "https://ts-mentor.invalid";

// src/contact.ts
var MENTOR_CONTACT_FALLBACK = "Message your mentor.";
async function fetchMentorContact(deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const origin = deps.origin ?? BACKEND_ORIGIN;
  const timeoutMs = deps.timeoutMs ?? 2e3;
  try {
    const res = await fetchImpl(`${origin}/ci/v1/mentor-contact`, {
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.status !== 200) return MENTOR_CONTACT_FALLBACK;
    const body = await res.json();
    if (typeof body !== "object" || body === null) return MENTOR_CONTACT_FALLBACK;
    const contact = body.contact;
    if (typeof contact !== "string") return MENTOR_CONTACT_FALLBACK;
    if (contact.trim() === "" || contact.length > 200) return MENTOR_CONTACT_FALLBACK;
    if (/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(contact)) return MENTOR_CONTACT_FALLBACK;
    return contact;
  } catch {
    return MENTOR_CONTACT_FALLBACK;
  }
}

// src/card.ts
var CARDS = {
  "no-submission": {
    headline: "This push didn't say which exercise to grade.",
    whose: "This is about the push itself, not about your code.",
    next: "Press Submit again in VS Code."
  },
  "no-exercise-dir": {
    headline: "The folder for this exercise isn't in what you sent.",
    whose: "This is about what reached GitHub, not about your code.",
    next: "Press Submit again; if it happens twice, message your mentor."
  },
  "pack-unknown": {
    headline: "The course files this was built from aren't on the server.",
    whose: "This is a course-setup problem, not something you did.",
    next: "Message your mentor \u2014 nothing you can do from here."
  },
  "pack-unreachable": {
    headline: "The course server didn't answer.",
    whose: "This is a server problem, not something you did.",
    next: "Wait a few minutes, then press Submit again."
  },
  "ingest-rejected": {
    headline: "Your work is safe, but the server didn't accept the result.",
    whose: "This is a setup problem on our side, not something you did.",
    next: "Message your mentor \u2014 this is a setup problem."
  },
  "ingest-payload": {
    headline: "Something is wrong with the grading setup, not with your code.",
    whose: "This is a grading-setup bug, not something you did.",
    next: "Message your mentor."
  },
  "ingest-unavailable": {
    headline: "The server that records results didn't answer.",
    whose: "This is a server problem, not something you did.",
    next: 'Ask your mentor to press "Re-run failed jobs".'
  },
  "pr-failed": {
    headline: "Your work is recorded. The page for your mentor's comments couldn't be opened.",
    whose: "Your grade is safe. This is a repository-settings problem, not something you did.",
    next: "Message your mentor."
  },
  "no-verdict": {
    headline: "This run couldn't check your work, and it isn't something you did.",
    whose: "It isn't something you did.",
    next: "Message your mentor."
  }
};
var DIAGNOSTIC_CARDS = /* @__PURE__ */ new Set(["pack-unknown", "ingest-payload", "no-verdict"]);
function renderCard(id, mentorContact, runUrl2) {
  const c = CARDS[id];
  return [
    `## ${c.headline}`,
    "",
    c.whose,
    "",
    `**What to do:** ${c.next}`,
    "",
    `${escapeSummaryText(mentorContact)} If you do, include this link:`,
    "",
    `\`${runUrl2}\``
  ].join("\n");
}
function renderDiagnostics(id, d) {
  if (!DIAGNOSTIC_CARDS.has(id)) return "";
  const lines = ["::group::ts-mentor diagnostics"];
  if (d.status !== void 0) lines.push(`status: ${d.status}`);
  if (d.exerciseId !== void 0) lines.push(`exerciseId: ${d.exerciseId}`);
  if (d.packVersion !== void 0) lines.push(`packVersion: ${d.packVersion}`);
  if (d.fileCount !== void 0) lines.push(`fileCount: ${d.fileCount}`);
  if (d.totalBytes !== void 0) lines.push(`totalBytes: ${d.totalBytes}`);
  if (d.gradeResult !== void 0) lines.push(`gradeResult: ${d.gradeResult}`);
  if (d.downloadOutcome !== void 0) lines.push(`downloadOutcome: ${d.downloadOutcome}`);
  if (d.responseBody !== void 0) lines.push("responseBody:", d.responseBody);
  lines.push("::endgroup::");
  return lines.join("\n");
}
async function writeCard(id, d = {}, deps = {}) {
  const contact = await fetchMentorContact(deps);
  appendSummary(renderCard(id, contact, runUrl()));
  console.log(`::error::${escapeData(CARDS[id].headline)}`);
  const diagnostics = renderDiagnostics(id, d);
  if (diagnostics !== "") console.log(diagnostics);
}

// src/overlay.ts
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join as join2, resolve, sep } from "node:path";

// src/fswalk.ts
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
var PROTECTED_PREFIXES = ["verify/", "node_modules/", ".ts-mentor/"];
function walkRegularFiles(root) {
  const out = [];
  const visit = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const r = rel === "" ? name : `${rel}/${name}`;
      const st = lstatSync(abs);
      if (st.isDirectory()) visit(abs, r);
      else if (st.isFile()) out.push(r);
    }
  };
  visit(root, "");
  return out.sort();
}
function isProtected(rel, readonlyKeys) {
  if (readonlyKeys.has(rel)) return true;
  return PROTECTED_PREFIXES.some((p) => rel.startsWith(p));
}

// src/overlay.ts
function withinRoot(root, dest) {
  return dest === root || dest.startsWith(root + sep);
}
function overlay(opts) {
  const ws = resolve(opts.workspaceDir);
  const exercise = JSON.parse(readFileSync(join2(ws, "exercise.json"), "utf8"));
  const ro = new Set(Object.keys(exercise.readonlyFiles));
  for (const rel of walkRegularFiles(ws)) {
    if (!isProtected(rel, ro)) rmSync(join2(ws, ...rel.split("/")));
  }
  const src = join2(resolve(opts.repoDir), "exercises", ...opts.exerciseId.split("/"));
  for (const rel of walkRegularFiles(src)) {
    if (isProtected(rel, ro)) continue;
    const dest = resolve(ws, ...rel.split("/"));
    if (!withinRoot(ws, dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(join2(src, ...rel.split("/"))), { mode: 420 });
  }
}

// src/preflight.ts
import { existsSync, readFileSync as readFileSync2, statSync } from "node:fs";
import { join as join3 } from "node:path";
var EXERCISE_ID_RE = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
var PACK_VERSION_RE = /^[A-Za-z0-9._-]+@[0-9a-f]{12}$/;
function runPreflight(repoDir) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync2(join3(repoDir, "submission.json"), "utf8"));
  } catch {
    return { ok: false, card: "no-submission" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, card: "no-submission" };
  }
  const s = parsed;
  if (s.schemaVersion !== 1 || typeof s.exerciseId !== "string" || !EXERCISE_ID_RE.test(s.exerciseId) || typeof s.packVersion !== "string" || !PACK_VERSION_RE.test(s.packVersion)) {
    return { ok: false, card: "no-submission" };
  }
  const dir = join3(repoDir, "exercises", ...s.exerciseId.split("/"));
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return { ok: false, card: "no-exercise-dir" };
  }
  return {
    ok: true,
    exerciseId: s.exerciseId,
    packVersion: s.packVersion,
    slug: s.exerciseId.replaceAll("/", "-")
  };
}

// src/report.ts
import { existsSync as existsSync2, readFileSync as readFileSync5 } from "node:fs";
import { join as join5 } from "node:path";

// src/ingest.ts
var DELAYS_MS = [5e3, 15e3, 45e3];
async function mintToken(opts, fetchImpl) {
  const res = await fetchImpl(`${opts.requestUrl}&audience=${encodeURIComponent(opts.audience)}`, {
    headers: { authorization: `bearer ${opts.requestToken}` }
  });
  if (!res.ok) throw new Error(`token endpoint returned ${res.status}`);
  const body = await res.json();
  if (typeof body.value !== "string" || body.value === "") throw new Error("token endpoint returned no value");
  return body.value;
}
async function postVerdictWithRetry(payloadJson, opts, deps) {
  const audience = `${opts.origin}/ci/v1/verdicts`;
  let last = { status: 0, body: "" };
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (attempt > 1) await deps.sleep(DELAYS_MS[attempt - 2]);
    let status = 0;
    let body = "";
    try {
      const token = await mintToken({ ...opts, audience }, deps.fetchImpl);
      const res = await deps.fetchImpl(audience, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: payloadJson
      });
      status = res.status;
      body = await res.text();
    } catch (e) {
      status = 0;
      body = String(e);
    }
    if (status === 200 || status === 201) {
      let verdictId = "";
      try {
        verdictId = JSON.parse(body).verdictId ?? "";
      } catch {
      }
      return { ok: true, status, verdictId };
    }
    if (status === 0 || status === 429 || status >= 500) {
      last = { status, body };
      continue;
    }
    if (status === 401 || status === 403) return { ok: false, kind: "rejected", status, body };
    return { ok: false, kind: "payload", status, body };
  }
  return { ok: false, kind: "unavailable", status: last.status, body: last.body };
}

// src/payload.ts
import { createHash } from "node:crypto";
import { readFileSync as readFileSync3 } from "node:fs";
import { join as join4 } from "node:path";
var FILE_CAP = 256 * 1024;
var TOTAL_CAP = 2 * 1024 * 1024;
function buildPayloadFiles(exerciseDir, readonlyKeys) {
  const files = {};
  const digests = {};
  const omitted = [];
  let total = 0;
  for (const rel of walkRegularFiles(exerciseDir)) {
    if (isProtected(rel, readonlyKeys)) continue;
    const bytes = readFileSync3(join4(exerciseDir, ...rel.split("/")));
    if (bytes.byteLength > FILE_CAP) {
      omitted.push(rel);
      continue;
    }
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      omitted.push(rel);
      continue;
    }
    if (total + bytes.byteLength > TOTAL_CAP) {
      omitted.push(rel);
      continue;
    }
    total += bytes.byteLength;
    files[rel] = text;
    digests[rel] = createHash("sha256").update(bytes).digest("hex");
  }
  return { files, digests, omitted };
}

// src/pull.ts
function prBody(title, exerciseId) {
  return [
    `This is the work you sent in for **${title}**.`,
    "",
    `The acceptance criteria are in \`exercises/${exerciseId}/lesson.md\`.`,
    `The "Grading your work" check above shows what the grader found.`,
    "",
    "Your mentor will leave comments here. Reply to them on this page.",
    ""
  ].join("\n");
}
async function ensurePullRequest(opts, deps) {
  if (!opts.ref.startsWith("refs/heads/ticket/")) return { action: "none" };
  const branch = opts.ref.slice("refs/heads/".length);
  const owner = opts.repo.split("/")[0] ?? "";
  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${opts.token}`,
    "user-agent": "ts-mentor-ci",
    "x-github-api-version": "2022-11-28"
  };
  const listRes = await deps.fetchImpl(
    `${opts.apiBase}/repos/${opts.repo}/pulls?head=${owner}:${branch}&state=open`,
    { headers }
  );
  if (!listRes.ok) return { action: "failed", status: listRes.status, body: await listRes.text() };
  const open = await listRes.json();
  if (open.length > 0) return { action: "exists", url: open[0].html_url };
  const refRes = await deps.fetchImpl(
    `${opts.apiBase}/repos/${opts.repo}/git/ref/${encodeURIComponent(`heads/starter/${opts.slug}`)}`,
    { headers }
  );
  const base = refRes.status === 200 ? `starter/${opts.slug}` : opts.defaultBranch;
  const createRes = await deps.fetchImpl(`${opts.apiBase}/repos/${opts.repo}/pulls`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ title: opts.title, head: branch, base, body: prBody(opts.title, opts.exerciseId) })
  });
  if (createRes.status !== 201) {
    return { action: "failed", status: createRes.status, body: await createRes.text() };
  }
  const created = await createRes.json();
  return { action: "created", url: created.html_url };
}

// src/tar.ts
import { readFileSync as readFileSync4 } from "node:fs";
import { gunzipSync } from "node:zlib";
var BLOCK = 512;
var utf8Decoder = new TextDecoder("utf-8");
function nulTrim(buf) {
  const idx = buf.indexOf(0);
  return utf8Decoder.decode(idx === -1 ? buf : buf.subarray(0, idx));
}
function parseOctal(buf) {
  const s = nulTrim(buf).trim();
  return s === "" ? 0 : Number.parseInt(s, 8);
}
function parsePaxRecords(body) {
  const records = /* @__PURE__ */ new Map();
  let offset = 0;
  while (offset < body.length) {
    let spaceIdx = offset;
    while (spaceIdx < body.length && body[spaceIdx] !== 32) spaceIdx++;
    if (spaceIdx >= body.length) break;
    const lenStr = utf8Decoder.decode(body.subarray(offset, spaceIdx));
    const len = Number.parseInt(lenStr, 10);
    if (!Number.isFinite(len) || len <= 0) break;
    const recordEnd = offset + len;
    if (recordEnd > body.length) break;
    const record = utf8Decoder.decode(body.subarray(spaceIdx + 1, recordEnd - 1));
    const eq = record.indexOf("=");
    if (eq !== -1) records.set(record.slice(0, eq), record.slice(eq + 1));
    offset = recordEnd;
  }
  return records;
}
function readTarGz(tgzPath, want) {
  const tar = gunzipSync(readFileSync4(tgzPath));
  const result = /* @__PURE__ */ new Map();
  let pendingNameOverride;
  let zeroBlocks = 0;
  let offset = 0;
  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((b) => b === 0)) {
      zeroBlocks++;
      offset += BLOCK;
      if (zeroBlocks >= 2) break;
      continue;
    }
    zeroBlocks = 0;
    const nameField = nulTrim(header.subarray(0, 100));
    const prefixField = nulTrim(header.subarray(345, 500));
    const size = parseOctal(header.subarray(124, 136));
    const typeflag = String.fromCharCode(header[156] ?? 0);
    const headerName = prefixField !== "" ? `${prefixField}/${nameField}` : nameField;
    offset += BLOCK;
    const paddedSize = BLOCK * Math.ceil(size / BLOCK);
    const data = tar.subarray(offset, offset + size);
    if (typeflag === "x") {
      const path = parsePaxRecords(data).get("path");
      if (path !== void 0) pendingNameOverride = path;
      offset += paddedSize;
      continue;
    }
    if (typeflag === "g") {
      offset += paddedSize;
      continue;
    }
    if (typeflag === "L") {
      pendingNameOverride = nulTrim(data);
      offset += paddedSize;
      continue;
    }
    const name = pendingNameOverride ?? headerName;
    pendingNameOverride = void 0;
    if ((typeflag === "0" || typeflag === "\0") && want(name)) {
      result.set(name, data.slice());
    }
    offset += paddedSize;
  }
  return result;
}

// src/report.ts
function readVerdict(verdictPath) {
  if (!existsSync2(verdictPath)) return null;
  try {
    const raw = readFileSync5(verdictPath, "utf8");
    if (raw.trim() === "") return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function readSubmittedAt(repoDir) {
  try {
    const parsed = JSON.parse(readFileSync5(join5(repoDir, "submission.json"), "utf8"));
    return typeof parsed.submittedAt === "string" && parsed.submittedAt !== "" ? parsed.submittedAt : null;
  } catch {
    return null;
  }
}
async function runReport(env, deps) {
  const cardDeps = { fetchImpl: deps.fetchImpl, origin: env.backendOrigin };
  const verdict = readVerdict(env.verdictPath);
  if (verdict === null) {
    await writeCard("no-verdict", { gradeResult: env.needsGradeResult, downloadOutcome: env.downloadOutcome }, cardDeps);
    return 1;
  }
  const pre = runPreflight(env.repoDir);
  if (!pre.ok) {
    await writeCard(pre.card, {}, cardDeps);
    return 1;
  }
  const submittedAt = readSubmittedAt(env.repoDir);
  if (submittedAt === null) {
    await writeCard("no-submission", {}, cardDeps);
    return 1;
  }
  const exerciseJsonPath = `exercises/${pre.exerciseId}/exercise.json`;
  const tarEntries = readTarGz(env.packPath, (n) => n === exerciseJsonPath);
  const exerciseJsonBuf = tarEntries.get(exerciseJsonPath);
  if (exerciseJsonBuf === void 0) {
    await writeCard("pack-unknown", { exerciseId: pre.exerciseId, packVersion: pre.packVersion }, cardDeps);
    return 1;
  }
  const exercise = JSON.parse(new TextDecoder().decode(exerciseJsonBuf));
  const readonlyKeys = new Set(Object.keys(exercise.readonlyFiles));
  const exerciseDir = join5(env.repoDir, "exercises", ...pre.exerciseId.split("/"));
  const { files, digests, omitted } = buildPayloadFiles(exerciseDir, readonlyKeys);
  const payload = {
    schemaVersion: 1,
    submission: { schemaVersion: 1, exerciseId: pre.exerciseId, packVersion: pre.packVersion, submittedAt },
    verdict,
    files,
    omitted,
    digests
  };
  const payloadJson = JSON.stringify(payload);
  const outcome = await postVerdictWithRetry(
    payloadJson,
    { origin: env.backendOrigin, requestUrl: env.idTokenRequestUrl, requestToken: env.idTokenRequestToken },
    deps
  );
  if (outcome.ok) {
    appendSummary(`Result recorded (${outcome.verdictId})`);
  } else if (outcome.kind === "rejected") {
    console.log(outcome.body);
    await writeCard("ingest-rejected", { status: String(outcome.status), responseBody: outcome.body }, cardDeps);
    return 1;
  } else if (outcome.kind === "payload") {
    const totalBytes = Object.values(files).reduce((sum, v) => sum + Buffer.byteLength(v, "utf8"), 0);
    await writeCard("ingest-payload", {
      status: String(outcome.status),
      responseBody: outcome.body,
      exerciseId: pre.exerciseId,
      packVersion: pre.packVersion,
      fileCount: Object.keys(files).length,
      totalBytes
    }, cardDeps);
    return 1;
  } else {
    await writeCard("ingest-unavailable", { status: String(outcome.status), responseBody: outcome.body }, cardDeps);
    return 1;
  }
  const pull = await ensurePullRequest(
    {
      apiBase: env.apiBase,
      token: env.githubToken,
      repo: env.repo,
      ref: env.ref,
      slug: pre.slug,
      defaultBranch: env.defaultBranch,
      exerciseId: pre.exerciseId,
      title: exercise.title
    },
    deps
  );
  if (pull.action === "failed") {
    console.log(pull.body);
    await writeCard("pr-failed", { status: String(pull.status), responseBody: pull.body }, cardDeps);
    return 1;
  }
  if (pull.action === "created" || pull.action === "exists") {
    appendSummary(`Review page: ${pull.url}${pull.action === "exists" ? " (already open)" : ""}`);
  }
  return 0;
}

// src/cli.ts
function sleep(ms) {
  return new Promise((resolve2) => setTimeout(resolve2, ms));
}
function usage() {
  process.stderr.write(
    "usage: ci.mjs <preflight|overlay|summarize|report|card> [flags]\n"
  );
  process.exit(2);
}
async function main() {
  const argv = process.argv.slice(2);
  const subcommand = argv[0];
  if (subcommand === "preflight") {
    const { values } = parseArgs({ args: argv.slice(1), options: { repo: { type: "string" } } });
    const repo = values.repo;
    if (repo === void 0) usage();
    const result = runPreflight(repo);
    if (!result.ok) {
      await writeCard(result.card);
      return 1;
    }
    ghOutput({ exercise_id: result.exerciseId, pack_version: result.packVersion, slug: result.slug });
    return 0;
  }
  if (subcommand === "overlay") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: {
        repo: { type: "string" },
        exercise: { type: "string" },
        workspace: { type: "string" }
      }
    });
    if (values.repo === void 0 || values.exercise === void 0 || values.workspace === void 0) usage();
    try {
      overlay({ repoDir: values.repo, exerciseId: values.exercise, workspaceDir: values.workspace });
      return 0;
    } catch (e) {
      process.stderr.write(`ci overlay: ${e instanceof Error ? e.message : String(e)}
`);
      return 1;
    }
  }
  if (subcommand === "summarize") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: { verdict: { type: "string" }, exercise: { type: "string" } }
    });
    if (values.verdict === void 0 || values.exercise === void 0) usage();
    let verdict;
    try {
      verdict = JSON.parse(readFileSync6(values.verdict, "utf8"));
    } catch {
      console.log(`::error::${escapeData("The grader did not produce a result.")}`);
      return 1;
    }
    for (const line of annotationLines(verdict, values.exercise)) console.log(line);
    appendSummary(summaryMarkdown(verdict, values.exercise));
    return summarizeExitCode(verdict);
  }
  if (subcommand === "report") {
    const { values } = parseArgs({
      args: argv.slice(1),
      options: { repo: { type: "string" }, verdict: { type: "string" }, pack: { type: "string" } }
    });
    if (values.repo === void 0 || values.verdict === void 0 || values.pack === void 0) usage();
    return runReport(
      {
        repoDir: values.repo,
        verdictPath: values.verdict,
        packPath: values.pack,
        ref: process.env.GITHUB_REF ?? "",
        repo: process.env.GITHUB_REPOSITORY ?? "",
        apiBase: process.env.GITHUB_API_URL ?? "https://api.github.com",
        githubToken: process.env.GITHUB_TOKEN ?? "",
        defaultBranch: process.env.DEFAULT_BRANCH ?? "main",
        needsGradeResult: process.env.NEEDS_GRADE_RESULT ?? "",
        downloadOutcome: process.env.DOWNLOAD_OUTCOME ?? "",
        idTokenRequestUrl: process.env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "",
        idTokenRequestToken: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ?? "",
        backendOrigin: BACKEND_ORIGIN
      },
      { fetchImpl: fetch, sleep }
    );
  }
  if (subcommand === "card") {
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      options: {
        status: { type: "string" },
        "body-file": { type: "string" },
        "exercise-id": { type: "string" },
        "pack-version": { type: "string" }
      },
      allowPositionals: true
    });
    const id = positionals[0];
    if (id === void 0 || !(id in CARDS)) usage();
    const diagnostics = {};
    if (values.status !== void 0) diagnostics.status = values.status;
    if (values["exercise-id"] !== void 0) diagnostics.exerciseId = values["exercise-id"];
    if (values["pack-version"] !== void 0) diagnostics.packVersion = values["pack-version"];
    if (values["body-file"] !== void 0) {
      try {
        diagnostics.responseBody = readFileSync6(values["body-file"], "utf8");
      } catch {
      }
    }
    await writeCard(id, diagnostics);
    return 0;
  }
  usage();
}
main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`ci: internal error: ${err instanceof Error ? err.stack ?? err.message : String(err)}
`);
    process.exit(2);
  }
);
