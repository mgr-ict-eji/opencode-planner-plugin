import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const PERSONA_FILES = [
  "builder-full.md",
  "builder-guided-execute.md",
  "builder-guided-plan.md",
  "builder-plan.md",
];

const DEFAULT_REPOSITORY = "mgr-ict-eji/opencode-planner-plugin";

function repositoryName(value) {
  const match = String(value || DEFAULT_REPOSITORY).trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) throw new Error("BUILDER_PERSONA_REPO must use owner/repository format");
  return { owner: match[1], repo: match[2] };
}

function githubHeaders() {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "opencode-planner-plugin",
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

async function githubJson(fetchImpl, url) {
  const response = await fetchImpl(url, { headers: githubHeaders() });
  const text = await response.text();
  if (!response.ok) throw new Error(`GitHub API ${response.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { throw new Error("GitHub API returned invalid JSON"); }
}

function decodeContent(data) {
  if (data?.type !== "file" || typeof data.content !== "string") throw new Error("GitHub persona file is not a readable file");
  return Buffer.from(data.content.replace(/\s/g, ""), "base64").toString("utf8");
}

export function createPersonaInstaller({ fetchImpl = (...args) => fetch(...args), fsImpl = fs, randomImpl = Math.random } = {}) {
  return async function installPersona(directory, repository = process.env.BUILDER_PERSONA_REPO) {
    const { owner, repo } = repositoryName(repository);
    const release = await githubJson(fetchImpl, `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`);
    const tag = typeof release.tag_name === "string" && release.tag_name.trim();
    if (!tag) throw new Error("Latest GitHub release has no tag_name");

    const root = path.resolve(directory, ".opencode", "agent");
    const tempRoot = await fsImpl.mkdtemp(path.join(os.tmpdir(), `opencode-persona-${process.pid}-${Math.floor(randomImpl() * 1e9)}-`));
    const staged = [];
    try {
      for (const file of PERSONA_FILES) {
        const data = await githubJson(fetchImpl, `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/agent/${encodeURIComponent(file)}?ref=${encodeURIComponent(tag)}`);
        const content = decodeContent(data);
        const tempPath = path.join(tempRoot, file);
        await fsImpl.mkdir(path.dirname(tempPath), { recursive: true });
        await fsImpl.writeFile(tempPath, content, "utf8");
        staged.push({ file, tempPath });
      }

      await fsImpl.mkdir(root, { recursive: true });
      for (const { file, tempPath } of staged) await fsImpl.rename(tempPath, path.join(root, file));
      return JSON.stringify({ ok: true, repository: `${owner}/${repo}`, release: tag, files: staged.map(({ file }) => `.opencode/agent/${file}`) });
    } finally {
      await fsImpl.rm(tempRoot, { recursive: true, force: true });
    }
  };
}

export { DEFAULT_REPOSITORY };
