# Plugin Latest-Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct the planner plugin repository owner and configure OpenCode to resolve the unpinned current GitHub source while continuing to install the latest published persona release.

**Architecture:** Keep repository selection in `persona-installer.js`, with `BUILDER_PERSONA_REPO` as the explicit override and the corrected owner as the default. Keep runtime persona downloads on the existing `/releases/latest` API flow. Update the user's global OpenCode config separately because it is outside the plugin repository.

**Tech Stack:** Node.js ESM, Node built-in test runner, GitHub REST API, OpenCode JSON configuration.

## Global Constraints

- The default repository is `mgr-ict-eji/opencode-planner-plugin`.
- The plugin config reference is unpinned: `github:mgr-ict-eji/opencode-planner-plugin`.
- Persona installation uses GitHub's `/releases/latest` endpoint.
- Do not push commits.

---

### Task 1: Correct Repository Default and Documentation

**Files:**
- Modify: `plugins/persona-installer.js:12`
- Modify: `README.md:11-21`
- Test: `tests/persona-installer.test.js`

**Interfaces:**
- Consumes: `createPersonaInstaller()` and its existing `repository` override parameter.
- Produces: `DEFAULT_REPOSITORY === "mgr-ict-eji/opencode-planner-plugin"` and documentation matching the runtime behavior.

- [ ] **Step 1: Add a failing default-repository assertion**

Add the import for `DEFAULT_REPOSITORY` and a test:

```js
test("uses the published planner repository by default", async () => {
  assert.equal(DEFAULT_REPOSITORY, "mgr-ict-eji/opencode-planner-plugin");
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test tests/persona-installer.test.js`

Expected: FAIL because the current constant is `mgr-ict/opencode-planner-plugin`.

- [ ] **Step 3: Implement the minimal source and README correction**

Change the constant to:

```js
const DEFAULT_REPOSITORY = "mgr-ict-eji/opencode-planner-plugin";
```

Change the README install example to:

```json
{
  "plugin": ["github:mgr-ict-eji/opencode-planner-plugin"]
}
```

Change the default repository sentence to reference `mgr-ict-eji/opencode-planner-plugin`.

- [ ] **Step 4: Run the full test suite**

Run: `npm test`

Expected: all tests pass, including the default-repository assertion.

- [ ] **Step 5: Commit the plugin source change**

```bash
git add plugins/persona-installer.js README.md tests/persona-installer.test.js
git commit -m "fix: use published planner repository"
```

### Task 2: Unpin the User OpenCode Plugin Reference

**Files:**
- Modify: `/Users/vincentjenidy/.config/opencode/opencode.json:541-545`

**Interfaces:**
- Consumes: The existing `plugin` array in the global OpenCode config.
- Produces: An unpinned plugin entry that tracks `mgr-ict-eji/opencode-planner-plugin`.

- [ ] **Step 1: Replace only the pinned plugin entry**

Replace:

```json
"git+https://github.com/mgr-ict-eji/opencode-planner-plugin.git#v1.0.0"
```

with:

```json
"github:mgr-ict-eji/opencode-planner-plugin"
```

Preserve the Meridian and Superpowers entries and all unrelated config fields.

- [ ] **Step 2: Validate the JSON and exact entry**

Run:

```bash
node -e 'const fs=require("fs"); const c=JSON.parse(fs.readFileSync(process.env.HOME+"/.config/opencode/opencode.json","utf8")); if (!c.plugin.includes("github:mgr-ict-eji/opencode-planner-plugin")) process.exit(1); if (c.plugin.some((x) => String(x).includes("#v1.0.0"))) process.exit(1);'
```

Expected: exit code 0.

### Task 3: Final Verification and Commit Review

**Files:**
- Inspect: plugin repository worktree status and diff
- Inspect: `/Users/vincentjenidy/.config/opencode/opencode.json`

**Interfaces:**
- Consumes: Changes from Tasks 1 and 2.
- Produces: Verified local plugin commit and verified unpinned OpenCode configuration.

- [ ] **Step 1: Review the plugin repository history and diff**

Run:

```bash
git status --short
```

Expected: the latest commit is the repository correction, the diff has no whitespace errors, and no unintended files are modified.

- [ ] **Step 2: Verify the current release and managed files**

Run the `install_persona` tool after restarting OpenCode if needed.

Expected: release `v1.0.0` (or a newer published release if available) and the four files under `.opencode/agent/`.

- [ ] **Step 3: Report the commit and configuration behavior**

Report the local commit hash, test result, unpinned config entry, and the required OpenCode restart so the newly resolved plugin is loaded.
