#!/usr/bin/env node
import { scanRepository, severityRank, type Finding, type Severity } from "./index.js";

interface CliOptions {
  cwd: string;
  format: "text" | "json";
  failOn: Severity;
  help: boolean;
  version: boolean;
}

export function run(argv: string[]): number {
  const options = parseArgs(argv);

  if (options.help) {
    console.log(helpText());
    return 0;
  }

  if (options.version) {
    console.log("repo-onboarding-doctor 1.0.0");
    return 0;
  }

  const result = scanRepository({ cwd: options.cwd });
  if (options.format === "json") {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatText(result.root, result.filesScanned, result.findings));
  }

  return result.findings.some(
    (finding) => severityRank[finding.severity] >= severityRank[options.failOn]
  )
    ? 1
    : 0;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    cwd: ".",
    format: "text",
    failOn: "high",
    help: false,
    version: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }

    if (arg === "--version" || arg === "-v") {
      options.version = true;
      continue;
    }

    if (arg === "--format") {
      options.format = parseFormat(argv[++index]);
      continue;
    }

    if (arg.startsWith("--format=")) {
      options.format = parseFormat(arg.slice("--format=".length));
      continue;
    }

    if (arg === "--fail-on") {
      options.failOn = parseSeverity(argv[++index]);
      continue;
    }

    if (arg.startsWith("--fail-on=")) {
      options.failOn = parseSeverity(arg.slice("--fail-on=".length));
      continue;
    }

    if (arg === "--cwd") {
      options.cwd = argv[++index] ?? ".";
      continue;
    }

    if (arg.startsWith("--cwd=")) {
      options.cwd = arg.slice("--cwd=".length);
      continue;
    }

    options.cwd = arg;
  }

  return options;
}

function parseFormat(value: string | undefined): "text" | "json" {
  if (value === "text" || value === "json") {
    return value;
  }
  throw new Error("--format must be text or json");
}

function parseSeverity(value: string | undefined): Severity {
  if (value === "low" || value === "medium" || value === "high") {
    return value;
  }
  throw new Error("--fail-on must be low, medium, or high");
}

function formatText(root: string, filesScanned: number, findings: Finding[]): string {
  const lines: string[] = [];
  lines.push(`Repo onboarding doctor`);
  lines.push(`Root: ${root}`);
  lines.push(`Source files scanned: ${filesScanned}`);

  if (findings.length === 0) {
    lines.push("No onboarding gaps found.");
    return lines.join("\n");
  }

  lines.push("");
  lines.push(`Findings: ${findings.length}`);
  for (const finding of findings) {
    const path = finding.path ? ` ${finding.path}` : "";
    const evidence = finding.evidence ? ` evidence=${finding.evidence}` : "";
    lines.push(`  [${finding.severity}] ${finding.ruleId}${path}`);
    lines.push(`      ${finding.message}${evidence}`);
    lines.push(`      Fix: ${finding.fix}`);
  }

  return lines.join("\n");
}

function helpText(): string {
  return `Usage:
  repo-doctor [path] [--format text|json] [--fail-on low|medium|high]
  repo-onboarding-doctor --cwd ./my-project

Examples:
  repo-doctor .
  repo-doctor ../app --fail-on medium
  repo-doctor . --format json
`;
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
