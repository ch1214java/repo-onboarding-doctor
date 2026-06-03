import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

export type Severity = "low" | "medium" | "high";

export interface Finding {
  ruleId: string;
  severity: Severity;
  message: string;
  path?: string;
  evidence?: string;
  fix: string;
}

export interface ScanOptions {
  cwd?: string;
  maxFiles?: number;
}

export interface ScanResult {
  root: string;
  filesScanned: number;
  findings: Finding[];
}

interface PackageJson {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  engines?: Record<string, unknown>;
  packageManager?: unknown;
}

const SOURCE_EXTENSIONS = new Set([
  ".astro",
  ".cjs",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".svelte",
  ".ts",
  ".tsx",
  ".vue"
]);

const IGNORED_DIRS = new Set([
  ".git",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "examples",
  "node_modules",
  "out",
  "test",
  "tests",
  "__tests__"
]);

const LOCKFILES = [
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock"
];

export const severityRank: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3
};

export function scanRepository(options: ScanOptions = {}): ScanResult {
  const root = resolve(options.cwd ?? process.cwd());
  const maxFiles = options.maxFiles ?? 700;
  const findings: Finding[] = [];
  const packagePath = join(root, "package.json");
  const packageJson = readPackageJson(packagePath, findings);

  inspectPackageJson(root, packageJson, findings);
  inspectReadme(root, findings);
  inspectLockfiles(root, packageJson, findings);
  inspectEnvExample(root, maxFiles, findings);
  inspectCi(root, packageJson, findings);
  inspectGitignore(root, findings);

  const filesScanned = countScannableFiles(root, maxFiles);
  findings.sort(sortFindings);

  return {
    root,
    filesScanned,
    findings
  };
}

function readPackageJson(path: string, findings: Finding[]): PackageJson | undefined {
  if (!existsSync(path)) {
    findings.push({
      ruleId: "missing-package-json",
      severity: "medium",
      path: "package.json",
      message: "No package.json was found at the repository root.",
      fix: "Add package.json, or run this tool from the JavaScript project root."
    });
    return undefined;
  }

  try {
    return JSON.parse(readFileSync(path, "utf8")) as PackageJson;
  } catch (error) {
    findings.push({
      ruleId: "invalid-package-json",
      severity: "high",
      path: "package.json",
      message: "package.json is not valid JSON.",
      evidence: error instanceof Error ? error.message : String(error),
      fix: "Fix package.json syntax before onboarding contributors."
    });
    return undefined;
  }
}

function inspectPackageJson(
  root: string,
  packageJson: PackageJson | undefined,
  findings: Finding[]
): void {
  if (!packageJson) {
    return;
  }

  const scripts = packageJson.scripts ?? {};
  const scriptNames = Object.keys(scripts);
  const hasAnyDependency =
    hasEntries(packageJson.dependencies) || hasEntries(packageJson.devDependencies);

  if (scriptNames.length === 0) {
    findings.push({
      ruleId: "missing-scripts",
      severity: "medium",
      path: "package.json",
      message: "package.json does not define any scripts.",
      fix: "Add at least test/build/dev scripts so new contributors know the main commands."
    });
  }

  if (!hasScript(scripts, ["test"])) {
    findings.push({
      ruleId: "missing-test-script",
      severity: "medium",
      path: "package.json",
      message: "No test script is defined.",
      fix: "Add a test script, even if it runs a small smoke test first."
    });
  }

  if (hasAnyDependency && !hasScript(scripts, ["dev", "start"])) {
    findings.push({
      ruleId: "missing-run-script",
      severity: "low",
      path: "package.json",
      message: "No dev or start script is defined.",
      fix: "Add a dev or start script that launches the main local workflow."
    });
  }

  const nodeRange = stringValue(packageJson.engines?.node);
  if (!nodeRange) {
    findings.push({
      ruleId: "missing-node-engine",
      severity: "low",
      path: "package.json",
      message: "No engines.node range is defined.",
      fix: "Add engines.node so contributors use a compatible Node.js version."
    });
  } else if (!nodeVersionSatisfies(process.versions.node, nodeRange)) {
    findings.push({
      ruleId: "node-version-mismatch",
      severity: "high",
      path: "package.json",
      message: "Current Node.js version does not satisfy engines.node.",
      evidence: `current=${process.versions.node} required=${nodeRange}`,
      fix: "Switch Node versions or update engines.node if the range is stale."
    });
  }

  const packageManager = stringValue(packageJson.packageManager);
  if (!packageManager) {
    findings.push({
      ruleId: "missing-package-manager",
      severity: "low",
      path: "package.json",
      message: "No packageManager field is defined.",
      fix: "Add packageManager, for example npm@11.11.0, pnpm@10, yarn@4, or bun@1."
    });
  }

  const gitignore = join(root, ".gitignore");
  if (!existsSync(gitignore) && hasAnyDependency) {
    findings.push({
      ruleId: "missing-gitignore",
      severity: "medium",
      path: ".gitignore",
      message: "No .gitignore was found.",
      fix: "Add .gitignore and exclude node_modules, build output, logs, and local env files."
    });
  }
}

function inspectReadme(root: string, findings: Finding[]): void {
  const readme = findRootFile(root, /^readme\.md$/i);
  if (!readme) {
    findings.push({
      ruleId: "missing-readme",
      severity: "medium",
      path: "README.md",
      message: "No README.md was found at the repository root.",
      fix: "Add a README with install, setup, run, test, and troubleshooting steps."
    });
    return;
  }

  const content = readFileSync(readme, "utf8").toLowerCase();
  const hasInstall = /npm install|npm ci|pnpm install|yarn install|bun install/.test(content);
  const hasRun = /npm run|npm start|pnpm dev|yarn dev|bun run|docker compose/.test(content);
  const hasEnv = /\.env|environment variable|env var|configuration/.test(content);

  if (!hasInstall || !hasRun) {
    findings.push({
      ruleId: "readme-missing-quickstart",
      severity: "medium",
      path: basename(readme),
      message: "README is missing clear install or run commands.",
      fix: "Add a Quickstart section with copy-pasteable commands."
    });
  }

  if (!hasEnv && referencesEnvVars(root, 200).size > 0) {
    findings.push({
      ruleId: "readme-missing-env-docs",
      severity: "low",
      path: basename(readme),
      message: "Code references environment variables, but README does not mention configuration.",
      fix: "Document required environment variables and point to .env.example."
    });
  }
}

function inspectLockfiles(
  root: string,
  packageJson: PackageJson | undefined,
  findings: Finding[]
): void {
  if (!packageJson) {
    return;
  }

  const present = LOCKFILES.filter((file) => existsSync(join(root, file)));
  const hasAnyDependency =
    hasEntries(packageJson.dependencies) || hasEntries(packageJson.devDependencies);

  if (hasAnyDependency && present.length === 0) {
    findings.push({
      ruleId: "missing-lockfile",
      severity: "medium",
      message: "Dependencies are declared, but no package manager lockfile was found.",
      fix: "Commit exactly one lockfile from the package manager contributors should use."
    });
  }

  if (present.length > 1) {
    findings.push({
      ruleId: "multiple-lockfiles",
      severity: "medium",
      message: "Multiple package manager lockfiles were found.",
      evidence: present.join(", "),
      fix: "Keep one lockfile and remove the rest to avoid inconsistent installs."
    });
  }
}

function inspectEnvExample(root: string, maxFiles: number, findings: Finding[]): void {
  const envVars = referencesEnvVars(root, maxFiles);
  if (envVars.size === 0) {
    return;
  }

  const envExample = findRootFile(root, /^\.env(\.example|\.sample|\.template)$/i);
  if (!envExample) {
    findings.push({
      ruleId: "missing-env-example",
      severity: "high",
      path: ".env.example",
      message: "Code references environment variables, but no .env.example file was found.",
      evidence: Array.from(envVars).slice(0, 8).join(", "),
      fix: "Add .env.example with every required variable and safe placeholder values."
    });
    return;
  }

  const documented = new Set(
    readFileSync(envExample, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.split("=")[0]?.trim())
      .filter(Boolean)
  );
  const missing = Array.from(envVars).filter((name) => !documented.has(name));

  if (missing.length > 0) {
    findings.push({
      ruleId: "env-example-missing-vars",
      severity: "medium",
      path: basename(envExample),
      message: ".env.example does not document every referenced environment variable.",
      evidence: missing.slice(0, 8).join(", "),
      fix: "Add the missing variables with non-secret placeholder values."
    });
  }
}

function inspectCi(
  root: string,
  packageJson: PackageJson | undefined,
  findings: Finding[]
): void {
  if (!packageJson || !hasScript(packageJson.scripts ?? {}, ["test"])) {
    return;
  }

  const workflows = join(root, ".github", "workflows");
  const hasWorkflow =
    existsSync(workflows) &&
    readdirSync(workflows).some((file) => /\.(ya?ml)$/i.test(file));

  if (!hasWorkflow) {
    findings.push({
      ruleId: "missing-ci",
      severity: "low",
      path: ".github/workflows",
      message: "A test script exists, but no GitHub Actions workflow was found.",
      fix: "Add a CI workflow that runs install and npm test on pull requests."
    });
  }
}

function inspectGitignore(root: string, findings: Finding[]): void {
  const gitignorePath = join(root, ".gitignore");
  if (!existsSync(gitignorePath)) {
    return;
  }

  const content = readFileSync(gitignorePath, "utf8");
  const missing = ["node_modules", ".env"].filter((entry) => !content.includes(entry));
  if (missing.length > 0) {
    findings.push({
      ruleId: "gitignore-missing-common-entries",
      severity: "low",
      path: ".gitignore",
      message: ".gitignore is missing common local-only entries.",
      evidence: missing.join(", "),
      fix: "Add missing local-only entries to .gitignore."
    });
  }
}

function referencesEnvVars(root: string, maxFiles: number): Set<string> {
  const names = new Set<string>();
  const files = collectSourceFiles(root, maxFiles);
  const patterns = [
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
    /Deno\.env\.get\(['"]([A-Z][A-Z0-9_]*)['"]\)/g
  ];

  for (const file of files) {
    const content = readFileSync(file, "utf8");
    for (const pattern of patterns) {
      for (const match of content.matchAll(pattern)) {
        const name = match[1];
        if (name && !isCommonRuntimeEnv(name)) {
          names.add(name);
        }
      }
    }
  }

  return names;
}

function collectSourceFiles(root: string, maxFiles: number): string[] {
  const files: string[] = [];

  function walk(directory: string): void {
    if (files.length >= maxFiles) {
      return;
    }

    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (files.length >= maxFiles) {
        return;
      }

      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          walk(path);
        }
        continue;
      }

      if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        files.push(path);
      }
    }
  }

  walk(root);
  return files;
}

function countScannableFiles(root: string, maxFiles: number): number {
  return collectSourceFiles(root, maxFiles).length;
}

function hasEntries(value: Record<string, unknown> | undefined): boolean {
  return Boolean(value && Object.keys(value).length > 0);
}

function hasScript(scripts: Record<string, unknown>, names: string[]): boolean {
  return names.some((name) => typeof scripts[name] === "string" && scripts[name].trim());
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function findRootFile(root: string, pattern: RegExp): string | undefined {
  return readdirSync(root)
    .map((name) => join(root, name))
    .find((path) => statSync(path).isFile() && pattern.test(basename(path)));
}

function isCommonRuntimeEnv(name: string): boolean {
  return ["NODE_ENV", "CI", "PATH", "HOME", "PWD", "USER", "USERNAME"].includes(name);
}

function nodeVersionSatisfies(currentVersion: string, range: string): boolean {
  const current = parseVersion(currentVersion);
  const clauses = range
    .replace(/\|\|.*/, "")
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (clauses.length === 0 || range === "*") {
    return true;
  }

  return clauses.every((clause) => {
    const match = clause.match(/^(>=|<=|>|<|=|\^|~)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!match) {
      return true;
    }

    const operator = match[1] ?? "=";
    const expected = {
      major: Number(match[2]),
      minor: Number(match[3] ?? 0),
      patch: Number(match[4] ?? 0)
    };

    if (operator === "^" || operator === "~") {
      return current.major === expected.major && compareVersion(current, expected) >= 0;
    }

    if (operator === ">=") return compareVersion(current, expected) >= 0;
    if (operator === "<=") return compareVersion(current, expected) <= 0;
    if (operator === ">") return compareVersion(current, expected) > 0;
    if (operator === "<") return compareVersion(current, expected) < 0;
    return current.major === expected.major && compareVersion(current, expected) >= 0;
  });
}

function parseVersion(version: string): { major: number; minor: number; patch: number } {
  const [major = "0", minor = "0", patch = "0"] = version.split(".");
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch)
  };
}

function compareVersion(
  left: { major: number; minor: number; patch: number },
  right: { major: number; minor: number; patch: number }
): number {
  return (
    left.major - right.major ||
    left.minor - right.minor ||
    left.patch - right.patch
  );
}

function sortFindings(a: Finding, b: Finding): number {
  return (
    severityRank[b.severity] - severityRank[a.severity] ||
    a.ruleId.localeCompare(b.ruleId) ||
    (a.path ?? "").localeCompare(b.path ?? "")
  );
}

export function relativePath(root: string, path: string | undefined): string | undefined {
  if (!path) {
    return undefined;
  }
  return relative(root, resolve(root, path)) || path;
}
