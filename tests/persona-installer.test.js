import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPersonaInstaller, DEFAULT_REPOSITORY, PERSONA_FILES } from "../plugins/persona-installer.js";

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => typeof body === "string" ? body : JSON.stringify(body) };
}

test("uses the published planner repository by default", async () => {
  assert.equal(DEFAULT_REPOSITORY, "mgr-ict-eji/opencode-planner-plugin");
});

test("installs every managed persona file from the latest release", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "persona-test-"));
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith("/releases/latest")) return response(200, { tag_name: "v1.2.3" });
    const file = PERSONA_FILES.find((item) => url.includes(`/contents/agent/${item}?`));
    return response(200, { type: "file", content: Buffer.from(`# ${file}`).toString("base64") });
  };
  try {
    const result = JSON.parse(await createPersonaInstaller({ fetchImpl })(root, "acme/personas"));
    assert.equal(result.release, "v1.2.3");
    assert.equal(result.files.length, PERSONA_FILES.length);
    for (const file of PERSONA_FILES) assert.equal(await fs.readFile(path.join(root, ".opencode/agent", file), "utf8"), `# ${file}`);
    assert.equal(calls.length, PERSONA_FILES.length + 1);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("rejects an invalid configured repository before network access", async () => {
  let called = false;
  const installer = createPersonaInstaller({ fetchImpl: async () => { called = true; return response(200, {}); } });
  await assert.rejects(installer(process.cwd(), "not-a-repository"), /owner\/repository/);
  assert.equal(called, false);
});

test("does not replace existing files when a release file is missing", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "persona-test-"));
  const target = path.join(root, ".opencode/agent/builder-full.md");
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, "existing", "utf8");
  const fetchImpl = async (url) => {
    if (url.endsWith("/releases/latest")) return response(200, { tag_name: "v1.0.0" });
    return response(404, "missing");
  };
  try {
    await assert.rejects(createPersonaInstaller({ fetchImpl })(root, "acme/personas"), /GitHub API 404/);
    assert.equal(await fs.readFile(target, "utf8"), "existing");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
