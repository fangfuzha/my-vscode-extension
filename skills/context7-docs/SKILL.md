---
name: context7-docs
description: Fetch up-to-date library, framework and SDK documentation through the Context7 MCP server. Use whenever an answer depends on the current API surface of a dependency - a specific version's API, a migration, a configuration option, or a usage example - instead of relying on general knowledge.
---

# Context7 library documentation

The Context7 MCP server is registered by the "fangfuzha-vscode-extension" extension
(server label `Context7`). It indexes library documentation and returns version-accurate
snippets.

## When to use this skill

- The question is about a specific library's API: "how do I configure X", "what does this method return".
- The answer may have changed between versions: a deprecated API, a new major release, a renamed option.
- You need a working code example for a dependency, not a general description of the concept.

Do **not** use it for language-level questions, algorithm design, or anything you can answer
from the code already in the workspace.

## How to use it

1. **Resolve the library first.** Call `resolve-library-id` with the package name
   (and the framework name when it is ambiguous). Pick the match whose id matches the
   dependency in the project - check the version in `package.json`, `pyproject.toml`
   or the lockfile first, and prefer the entry for that exact library.
2. **Query the docs.** Call `query-docs` with the resolved id and a focused question.
   Keep the question scoped to one topic; several narrow questions beat one broad one.
3. **Iterate if needed.** If the answer is incomplete, query again with a more specific
   question or a different id from step 1.

## Rules

- Always resolve the id before querying; never guess an id.
- Match the project's version. Documentation for another major version is often wrong in
  exactly the detail the user cares about.
- Cite the resolved library id in the answer so the user can tell which version's docs
  you used.
- If the library is not in Context7, say so instead of substituting memory - then fall back
  to reading the dependency's own source or types in the workspace.
- The MCP server needs to be running. If the tools are unavailable, mention that in the
  answer rather than silently answering from memory.
