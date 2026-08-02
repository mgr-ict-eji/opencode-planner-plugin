# OpenCode Planner Plugin

GitHub-hosted OpenCode plugin for the Planner calendar/task backend and builder persona distribution.

## Install

Add the plugin to `opencode.json`:

```json
{
  "plugin": ["github:mgr-ict-eji/opencode-planner-plugin"]
}
```

The plugin registers the Planner tools and dynamically exposes `/install-persona`.

## Persona installation

`/install-persona` downloads the newest GitHub release and installs the managed builder agents into `.opencode/agent/`.

Set `BUILDER_PERSONA_REPO=owner/repository` to use another persona repository. The default is `mgr-ict-eji/opencode-planner-plugin`.

The installer only replaces the four managed builder Markdown files and leaves other project agents unchanged. `GITHUB_TOKEN` may be set to avoid GitHub API rate limits.
