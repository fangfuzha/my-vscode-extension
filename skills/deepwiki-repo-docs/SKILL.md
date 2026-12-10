---
name: deepwiki-repo-docs
description: Understand an unfamiliar repository through the DeepWiki or Devin MCP server - its architecture, module layout, and how a specific feature is implemented. Use when the user asks how a repository works, where something lives, or wants a walkthrough of code before editing it.
---

# DeepWiki repository documentation

The DeepWiki MCP server is registered by the "fangfuzha-vscode-extension" extension
(server label `DeepWiki`). Depending on the configured connection mode it points at the
public DeepWiki endpoint or the authenticated Devin endpoint:

- **Public mode** (`https://mcp.deepwiki.com/mcp`): no authentication, public repositories only.
- **Devin mode** (`https://mcp.devin.ai/mcp`): uses the configured Devin API key, so private
  repositories are readable too. When no API key is configured, the extension falls back to
  the public endpoint and the tools only see public repositories.

## When to use this skill

- "How does this project work?" / "where is X implemented?"
- You need to change code in a repository you have never seen and need a map first.
- The user asks for an architecture summary or a feature walkthrough.

Do **not** use it for a repository that is already open in the workspace - read the code
there instead; the local source is always more accurate.

## How to use it

1. **Get the topic list.** Call `read_wiki_structure` for the repository
   (`owner/repo`). It returns the documentation topics available.
2. **Read the relevant topic.** Call `read_wiki_contents` for the topic that covers the
   question. Read more than one topic when the question spans areas.
3. **Ask a concrete question.** Call `ask_wiki_question` for a specific question
   ("where is the request retry logic implemented?") when the topic list alone is not enough.
   Use `list_available_repos` first when the repository name is not known.

## Rules

- Use the exact `owner/repo` identifier; for private repositories the Devin mode must be
  active, otherwise the tools will not find them.
- Prefer the structural tools before asking questions: the topic list is cheaper and more
  reliable than a free-form question.
- Treat the returned documentation as a map, not as ground truth. Verify the exact function
  or file before you edit it, and prefer the workspace source when the two disagree.
- If the tools report that a repository is not indexed, say so and fall back to exploring
  the repository directly.
