# Plugin Latest-Source Design

## Goal

Correct the planner plugin's default persona repository and make the user's
OpenCode configuration reference the unpinned GitHub repository so the plugin
resolver can load the current source version.

## Scope

- Change the installer default from `mgr-ict/opencode-planner-plugin` to
  `mgr-ict-eji/opencode-planner-plugin`.
- Update the README examples and repository documentation.
- Add coverage for the corrected default repository.
- Change the user's plugin entry from the pinned `#v1.0.0` reference to
  `github:mgr-ict-eji/opencode-planner-plugin`.
- Keep persona downloads tied to GitHub's `/releases/latest` endpoint.

## Behavior

The `install_persona` tool will continue to download the latest published
release and install the four managed builder agent files. A configured
`BUILDER_PERSONA_REPO` value still overrides the default. The unpinned plugin
entry permits OpenCode's package resolver to track the repository's current
version; it does not alter the runtime persona release lookup.

## Verification

- Run the plugin's complete Node test suite.
- Verify the source tree has no unintended changes.
- Verify the OpenCode config contains the unpinned, corrected repository entry.

## Commit Structure

Commit the design document separately, then commit the implementation changes.
Do not push either commit unless explicitly requested.
