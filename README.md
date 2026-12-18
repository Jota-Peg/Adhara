# Adhara

[![CI](https://github.com/Jota-Peg/Adhara/actions/workflows/ci.yml/badge.svg)](https://github.com/Jota-Peg/Adhara/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Jota-Peg/Adhara)](https://github.com/Jota-Peg/Adhara/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Adhara is a local Linux app that reads a project's agent context files (`AGENTS.md`, `CLAUDE.md`, memory, skills, subagents and the documents they point to) and maps how they reference each other. Every relation it shows comes from an explicit reference written in a file, with the file, line and excerpt as evidence. It never executes what it reads. It audits broken and ambiguous references, shows what changed on disk since a saved scan, and ships a CLI (`aae`) that writes JSON for scripts, CI and coding agents.

![Map of a file in the dark theme: a launch plan (launch.md), the AGENTS.md and the publish skill that cite it, the style guide it points to and a missing reference highlighted, with the “Broken reference” observation open over the file's text: the line that cites it and where the target was looked for](docs/images/map-observation.png)

<sub>The map of one file, the observation for a missing reference and the line it comes from, in a small synthetic example agent.</sub>

## Why

An agent's architecture lives in files that cite each other: instructions, memory, skills, manifests. As it grows, simple questions get hard to answer with certainty. _Where does this file point? Who points to it? What is the shortest path from A to B?_ Adhara answers them from the explicit references in the files, with evidence you can check.

## What it does

- **Inspect.** A file tree, search, a folder **Structure** and a **Map**: of a folder, its items and the references between them; of a file, its incoming and outgoing relations, with the evidence for each. The map is always contextual, never one global graph. Up to 12 projects can be open at once, with parent/child relations and nesting level.
- **Harness conventions.** A harness loads some files with no link to them. Adhara knows which from fixed, versioned tables for Claude Code and its plugins, Codex, Cursor, Antigravity and the `AGENTS.md` convention as the agents.md site describes it. Another harness that reads `AGENTS.md` may load other files. The scan starts from these files, so a rule that nothing links to still counts as reachable. The inspector names the harnesses whose conventions cover each file (“Conventions: Claude Code, Codex”), and a hook in the Claude Code settings or in a plugin appears as a **Hook** relation to its script.
- **Trace.** The shortest path between two files, following the direction of the references or in both directions.
- **Audit.** Missing and ambiguous references with their candidates, targets that exist only above the opened directory, references resolved by name in another project inside the opened folder, hook scripts that are not executable, invalid manifests, reading limits, documents with no path from the entry points or from the files a harness loads on its own, and structural signals such as cycles, repeated references and files with many outgoing links.
- **Context.** What a session of each harness, started at the project or at one of its folders, loads by itself, with sizes: at the start, then by description only, on demand and as configuration, and what stays out and why. It includes the files the harness reads outside the project, such as the user's folder and Claude Code's memory. On the project map you can open the memory index and individual notes directly.
- **Summary.** Counts from the scan, in two tabs under the **Summary** button of the top bar: **Scan** and **References**.
- **Compare scans.** What changed on disk since a saved scan, by file, relation and observation. The comparison survives restarts. Choose when to save a new scan for one project or all open projects. A Git commit leaves the saved scan unchanged.
- **New architecture.** Creates a new directory from explicit primitives and relations, which you review before anything is written. It never overwrites an existing directory.
- **Edit (off by default).** In the inspector you can fix an existing Markdown document or a JSON configuration file such as `settings.json` or `.mcp.json`, in a project or among the files a harness reads outside it. Each project, and each place outside the projects, has its own permission to edit. Each save checks the file's hash on disk, so it never silently overwrites changes made by another program. You can undo the last save. The app keeps no versions, so use Git for history.
- **Delete and commit.** Check [which links will break](docs/user-guide.md#deleting-a-file) before permanently deleting a file. In a Git project, [review and commit](docs/user-guide.md#committing-documents-with-git) selected document changes and tracked deletions on the current branch. The commit stays local.
- **CLI.** `aae` audits, gates CI, compares audits, binds requirements to content and inventories files.

![Context view in the dark theme, Claude Code tab: CLAUDE.md and the AGENTS.md it imports at the start, with a SessionStart hook, a skill by description only, a rule with paths on demand, two hooks of settings.json under configuration, and a subagent with no name that does not enter](docs/images/context.png)

<sub>The Context view of the same example: what a Claude Code session started at its root loads by itself.</sub>

Adhara opens in the dark theme and uses Portuguese for browsers set to Portuguese, English otherwise. Switch languages on Home or under **More**. The [user guide](docs/user-guide.md) walks through it in full.

## A hygiene routine with the CLI

A link in a context file breaks after a rename, a rule moves to another line, a file stops being reachable. The `aae` CLI turns each of these into a check with stable exit codes, which you or your coding agent can run after each change to the context files, by hand or in CI.

Every command prints one JSON object on stdout. The full reference, with the exit codes and the limits of each report, is [docs/cli.md](docs/cli.md), along with `aae --help` and `aae schema`. In the examples, `path/to/project` is the directory you want to check.

### 1. Baseline

Record the files and get a compact audit.

```sh
aae inventory --root path/to/project > inventory-before.json
aae audit --root path/to/project --summary
```

`--summary` keeps the status, the counts by code (`summary.byCode`), the files that cause and receive the most findings (`topSources`, `topTargets`) and the metrics, without the individual findings. Among the metrics, `metrics.mass.alwaysLoaded.byHarness` lists, for each harness detected at a root, the project's files loaded at the start of a session there and their bytes.

### 2. Gate

A broken reference is a `warning`, and a warning alone does not fail the audit. `--fail-on` makes the gate explicit:

```sh
aae audit --root path/to/project --fail-on broken   # exit 1 while a broken reference exists
```

On a sample project with one missing target, the report says why it failed and where:

```json
"status": "fail", "gate": {"failOn": ["broken"], "matched": {"broken": 1}},
"findings": [{"id": "0b9744a4b4e6956c", "code": "broken", "severity": "warning",
  "message": "Target not found: ../../runbooks/rollback.md",
  "path": "skills/publish-release/SKILL.md", "line": 6, ...}]
```

`--fail-on` is repeatable and accepts any finding code. `--fail-on any` fails on every `warning` or `error`. Treat only exit `0` as a pass.

A finding the project expects, such as the example links in a style guide, can be marked with a reason. A folder that is not agent context, such as an archive, can be left out of the scan. Both go in the `agent-architecture.json` at the project root:

```json
{"scope": {"version": 2, "exclude": ["archive"]},
 "expected": [{"code": "broken", "in": "docs/link-syntax.md", "reason": "Examples of link syntax."}]}
```

A marked finding stays in the report, with its reason, but no longer counts for the status or `--fail-on`. The formats are in [project marks](docs/reading-model.md#project-marks) and [scope declaration](docs/reading-model.md#scope-declaration).

### 3. Before and after

Keep a full audit (without `--summary`) from before a change and compare it with one from after:

```sh
aae audit --root path/to/project > before.json
# ... edit the context files ...
aae audit --root path/to/project > after.json
aae compare-audit --before before.json --after after.json --fail-on any
```

`compare-audit` matches findings by a stable `id` and reports them as new, resolved or persisting. With `--fail-on`, only a new finding of a listed code fails, and `--fail-on any` also fails on `audit-context-differs`, when the two reports were not made under the same conditions ([audit delta](docs/cli.md#audit-delta)). A `--summary` report carries no findings, and a report with another `version` cannot be matched: `compare-audit` refuses both with exit 2, so run those audits again.

### 4. Requirements bound to content

When some lines must stay reachable from the entry file, such as a release rule or a safety policy, write them in a suite and freeze it:

```json
{"version": 1, "entry": "AGENTS.md", "scenarios": [{"id": "release", "triggers": [],
  "required": [{"path": "memory/decisions.md", "startLine": 3, "endLine": 3}],
  "conditional": [], "forbidden": [], "maxReads": 6, "maxBytes": 8192, "maxHops": 3}]}
```

```sh
aae freeze --root path/to/project --suite suite.json > frozen.json
aae audit  --root path/to/project --suite frozen.json
```

`forbidden`, `maxReads` and `maxBytes` are validated, but no command measures them: they declare limits for an agent evaluation run outside the CLI with the same suite. `freeze` binds each requirement to a `contentHash` of its lines. It writes no files, hence the redirect. Keep `suite.json` and `frozen.json` outside the project.

Later, `audit --suite frozen.json` reports the shortest path to each active requirement. If the content of those lines changes, both that command and `aae freeze --root path/to/project --suite frozen.json` flag it as `requirement-stale` with exit `3`, rather than silently following whatever the lines now say.

If the lines only moved, `freeze --relocate` moves the requirement, but only when they exist in exactly one place and the snapshot is complete (`snapshotPartial: false`). `--rebind` accepts the new content without reviewing it, so check the lines first.

### 5. Prove nothing else changed

Take another inventory and diff the two by `sha256`:

```sh
aae inventory --root path/to/project > inventory-after.json
```

`inventory` records hashes and sizes of regular files, never their content. It does not compare inventories itself.

### Let the agent discover the contract

`aae schema` describes every command, option, exit code and report version in JSON, with valid example suites and two step-by-step routines (`workflow.audit` and `workflow.overhaul`). It reads no project, so your coding agent can run it first.

### What the CLI does not tell you

A static reference does not prove an agent followed it. The harness tables come from each harness's documentation, and the tool does not observe what a running harness loads. Sizes are bytes, not tokens.

<a id="install-and-run"></a>

## Install

Requirements:

- Linux, the only supported system.
- Python 3.10+ as `/usr/bin/python3`. The installed commands call that interpreter and do not use a Python from pyenv, conda or a venv.
- Node 22.12+ and npm, for the build only. npm does not refuse an older Node, so check `node --version` first.
- Git to clone the repository and to review or commit local changes in Adhara. Other app features work without Git.
- Chromium or Google Chrome, to open the app in a window of its own, with its own profile. Without either, the launcher opens an ordinary window of the default browser through `xdg-open`.

```sh
git clone https://github.com/Jota-Peg/Adhara.git
cd Adhara
npm ci
npm run build
python3 scripts/install.py
adhara
```

The installer copies the app to `~/.local/share/adhara`, creates the `adhara` and `aae` commands in `~/.local/bin` and adds an entry to the applications menu. Once installed, the app needs no Node, CDN or internet connection.

To call the commands by name, `~/.local/bin` must be on your `PATH`. If it was not there before the installation, a new terminal is usually not enough. Log out and back in (on many distributions the login profile adds `~/.local/bin` once the folder exists), add it to your `PATH` yourself, or use the full path, such as `~/.local/bin/adhara`. The menu entry works either way.

To update, first stop the background server as described in [Uninstall](#uninstall). The launcher reuses a running server, and that server keeps the old code. Then, in the clone, run `git pull` (or check out a release tag), `npm ci`, `npm run build` and `python3 scripts/install.py`. Reinstalling preserves your saved projects, notes and saved scans.

### Upgrading from 1.0.0

Version 1.0.0 was called Agent Architecture Explorer. It installed into `~/.local/share/agent-architecture-explorer`, with the `agent-architecture-explorer` command and a menu entry of that name. Before installing the new version, close the app window and stop its background server, as in [Uninstall](#uninstall) but with the old folder's `state/server.json`. If that server is still running, the installer stops without changing anything and prints its PID. It also stops while a server of the new version, started from a clone, is using the old state.

The installer then renames the old folder to `~/.local/share/adhara`, in one step and without copying, so the saved projects, notes, saved scans, `protected-paths.txt` and the profile of the app window come along unchanged. At the old name it leaves a folder that holds only `state`, a link to the new state, so code of version 1.0.0 still on the machine, such as a clone, reads the same state and the same `protected-paths.txt`. Once you no longer run version 1.0.0, remove that folder whole with `rm -r ~/.local/share/agent-architecture-explorer`. Never name the link with a trailing slash, as in `…/agent-architecture-explorer/state/`: that deletes the contents of the app's state. The installer also removes the old command and menu entry, but only when they still point at the old folder. The `aae` command keeps its name.

If a server of version 1.0.0 is still running on the app's port, `adhara` stops with a message instead of opening the app. Stop that server, then open Adhara again. Version 1.0.0 does not check for Adhara: before reinstalling or opening it, close Adhara and stop its server.

If `~/.local/share/adhara` already exists, the installer moves and merges nothing. It installs into the new folder, leaves the old one in place and says so in one line. The old folder's `state/protected-paths.txt` keeps protecting while it is there. If `~/.local/share/adhara` is a link to the old folder, or the old folder cannot be reached, the installer stops without changing anything and says why.

### Use the CLI without installing

This form works only from the root of the cloned folder:

```sh
python3 -B -m server.cli audit --root path/to/project --summary
```

From any other directory, use `python3 path/to/Adhara/scripts/aae.py` instead. The installed `aae` command works from any directory and resolves relative paths against it.

### Uninstall

The server keeps running in the background between windows, and removing the files does not stop it. Close the app window, then stop the server. Its PID is in `server.json`, in the app's state folder:

```sh
cat ~/.local/share/adhara/state/server.json   # {"port": ..., "pid": PID}
ps -p PID -o args=   # must show .../server/main.py of the app folder, or of the disk it links to
kill PID
```

If `ps` prints nothing, the server has already stopped, so skip the `kill`. If it shows another program, do not kill it.

If `server.json` is missing, or to double-check, run `pgrep -af '[s]erver/main.py'`. It lists every server of the app still running, with its PID and the folder it runs from, also when `~/.local/share/adhara` is a link to another disk, and prints nothing once they are stopped. The brackets keep the pattern from matching the shell that runs it.

Only then remove the installed paths. If the installer said “Left in place” when you upgraded from 1.0.0, the folder at the old name is still version 1.0.0's own, with its state: remove it only if you no longer need that state.

```sh
rm ~/.local/share/applications/adhara.desktop
rm ~/.local/bin/adhara ~/.local/bin/aae
rm -r ~/.local/share/adhara
rm -r ~/.local/share/agent-architecture-explorer   # only after an upgrade from 1.0.0
```

Remove that last folder whole. When the upgrade moved the old folder, it holds only the `state` link, and naming that link with a trailing slash, as in `rm -r ~/.local/share/agent-architecture-explorer/state/`, would delete the contents of the app's state.

The app folder also holds your saved projects, notes and saved scans, and `state/protected-paths.txt` if you created it. That list protects directories for every server and CLI on the machine, including a CLI run from a clone. Removing the folder ends that protection.

The [user guide](docs/user-guide.md#installation-state-and-removal) covers state, protected paths and the local server in detail.

## Privacy and safety

Reading is local and offline. Inspecting a directory never writes into it or executes what it reads, and the local server listens only on `127.0.0.1`. With a project open, the app also reads the files a harness documents outside it, by fixed paths and patterns, never by walking a folder: in the user's folder of each harness, in Claude Code's memory for the project, and in the folders above the project that are below your home folder. It never reads credentials, history or sessions there.

Creating a directory requires review. Saving a file requires editing permission for its location. You can authorize deletion of one file while keeping editing off. Adhara asks for confirmation before every deletion. A local Git commit requires editing permission for the open project, a file selection and a message. Adhara never pushes commits.

[SECURITY.md](SECURITY.md) describes what the server's guard covers and what it does not.

## Documentation

| Document | Contents |
| --- | --- |
| [User guide](docs/user-guide.md) | Interface and state |
| [Reading model](docs/reading-model.md) | What becomes a relation, target resolution, scope, audit and limits |
| [CLI](docs/cli.md) | Contracts, commands and exit codes |
| [SPECS](SPECS.md) | Product requirements and contracts |
| [Index](docs/README.md) | Every other document |

<a id="develop-with-coding-agents"></a>

## Contributing

Report bugs and proposals in this repository's issues. Issues and pull requests can be in English or Portuguese. Before sending code, read [CONTRIBUTING.md](CONTRIBUTING.md), on development, tests and the evidence policy, and the [code of conduct](CODE_OF_CONDUCT.md).

If you contribute with a coding agent, the repository carries instructions for it:

- [AGENTS.md](AGENTS.md) holds the project rules for any agent, such as Codex, Cursor or Claude Code: what must not change, where each feature lives and how to verify a change. It is the agent's counterpart to the contributing guide.
- [CLAUDE.md](CLAUDE.md) imports `AGENTS.md` and, with `.claude/`, adds what is specific to Claude Code: permissions and the `run-isolated` skill, which starts the app with temporary state.

These files are for contributors: the app does not read them, and the `AGENTS.md` and `CLAUDE.md` it shows are those of the directories you open.

## Security

Report vulnerabilities privately through GitHub, under **Security › Report a vulnerability** in this repository. Do not open a public issue. [SECURITY.md](SECURITY.md) has the details.

## License and changelog

[MIT](LICENSE). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).
