import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanRepository } from "../src/index.js";

function fixture(): string {
  return mkdtempSync(join(tmpdir(), "repo-doctor-"));
}

describe("scanRepository", () => {
  it("flags missing env examples when source references env vars", () => {
    const root = fixture();
    mkdirSync(join(root, "src"));
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        scripts: { test: "echo ok", dev: "node src/index.js" },
        dependencies: { express: "^5.0.0" },
        engines: { node: ">=20" },
        packageManager: "npm@11.11.0"
      })
    );
    writeFileSync(join(root, "README.md"), "## Quickstart\nnpm install\nnpm run dev\n");
    writeFileSync(join(root, "package-lock.json"), "{}");
    writeFileSync(join(root, ".gitignore"), "node_modules\n.env\n");
    writeFileSync(join(root, "src", "index.js"), "console.log(process.env.DATABASE_URL)");

    const result = scanRepository({ cwd: root });

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "missing-env-example",
          severity: "high"
        })
      ])
    );
  });

  it("flags multiple lockfiles", () => {
    const root = fixture();
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        scripts: { test: "echo ok", start: "node index.js" },
        dependencies: { vite: "^7.0.0" },
        engines: { node: ">=20" },
        packageManager: "npm@11.11.0"
      })
    );
    writeFileSync(join(root, "README.md"), "npm install\nnpm start\n");
    writeFileSync(join(root, "package-lock.json"), "{}");
    writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'");
    writeFileSync(join(root, ".gitignore"), "node_modules\n.env\n");

    const result = scanRepository({ cwd: root });

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "multiple-lockfiles",
          severity: "medium"
        })
      ])
    );
  });

  it("passes a documented minimal package", () => {
    const root = fixture();
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    mkdirSync(join(root, "src"));
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        scripts: { test: "echo ok", dev: "node src/index.js" },
        devDependencies: { vitest: "^4.0.0" },
        engines: { node: ">=20" },
        packageManager: "npm@11.11.0"
      })
    );
    writeFileSync(join(root, "README.md"), "## Quickstart\nnpm install\nnpm run dev\nConfiguration uses .env.example.\n");
    writeFileSync(join(root, "package-lock.json"), "{}");
    writeFileSync(join(root, ".env.example"), "DATABASE_URL=\n");
    writeFileSync(join(root, ".gitignore"), "node_modules\n.env\n");
    writeFileSync(join(root, ".github", "workflows", "ci.yml"), "name: CI\n");
    writeFileSync(join(root, "src", "index.js"), "console.log(process.env.DATABASE_URL)");

    const result = scanRepository({ cwd: root });

    expect(result.findings).toEqual([]);
  });
});
