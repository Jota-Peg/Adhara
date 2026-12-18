# Security

## How to report a vulnerability

Use GitHub's private reporting: in the **Security** tab of this repository, **Report a vulnerability**. Do not open a public issue. Describe what you were able to do, the steps to reproduce, the app version (`git describe --tags --always` in the clone you installed from, or the commit), the output of `aae --version` and your system; use synthetic directories and do not send the contents of private documents.

There is no promised response time and no bounty program.

## What the app is, from a security point of view

A local server that listens only on `127.0.0.1` and requires a session token on every API route except the one that delivers the token. It reads files of the user who runs it: the folders the user opens and, outside them, only the paths and patterns that each coding-agent harness documents (in the user's folder of a harness, in the memory of an open project and in the folders above it).

Adhara creates new directories after review. Editing covers an open project and the listed files in linked places outside it. Because each place needs its own permission, enabling editing in a project leaves its linked locations unchanged. Editing allows saves to Markdown and supported JSON settings files and deletion of eligible files. With editing off, a one-time permit can authorize deletion of a single reviewed file. A local Git commit requires editing permission for the project and applies only to selected changes. Adhara never pushes. See [SPECS, section 7](SPECS.md#7-components-api-and-persistence) for the API permissions and [section 8](SPECS.md#8-cli-installation-and-invariants) for protected paths.

- **Covered:** the local server serves only processes of the same system user that runs it, checked against the kernel's socket table on every connection, and refuses requests from other sites through the browser (Host, origin and session token); other users of the machine and web pages do not get the token or read or write files through it, and what another user sends does not go to the log, and neither does a path chosen by a page of another site. The launcher opens the window only on a server run by the same user.
- **Not covered:** any program of the same user, including an agent or a sandboxed process that can reach the loopback interface, receives the token. It can read text of files the user reads, create new directories, edit Markdown and JSON settings files, delete eligible files and make local Git commits outside the protected paths, and a settings file can hold a hook, a command the harness runs. Programs of the same user are treated as trusted. Root and any intermediary of the user that others can reach are also left out, such as the Vite development server, which forwards `/api` as the owner's process, or a port forward. Another user of the machine can still slow the app down by opening many connections, which are refused. An opened directory built for that purpose, with a very large file or set of files, can still keep a scan busy for minutes and hold up whatever waits for that scan. The patterns a project declares in its `agent-architecture.json`, those of the scope and those of the marks of the `expected` list, at their limits (200 patterns of 300 characters) are matched against each file, each folder of the walk (the `exclude` patterns, up to 200,000 names), or each finding of their class (and a mark that took nothing, against the files earlier marks took, up to 20,000 comparisons in a scan), under its whole path, and can multiply that cost. It can also exhaust the memory of the machine, during the scan or in the model the app keeps of an open project. A folder opened as a project is read whole, like any other: opening a harness's own folder, such as `~/.claude`, shows the text of every file in it, credentials and history included. The names a harness keeps private are left out only in the places the app reads outside the open projects.

## Scope of a report

In scope, for example:

- another system user or a web page obtaining the token, reading files or writing through the API, or having a request of theirs served as if it were the owner's;
- the launcher opening the window on another user's server;
- inspection writing into an opened directory, or creation overwriting an existing directory;
- editing writing without the permission of its place (the project, or the place outside it), outside the editable documents or inside a protected path, beyond the limits declared in the specification;
- deleting a file outside the granted location or reusing a one-time permit, committing unselected changes or losing unrelated staged changes;
- the app reading, outside the opened directories, a path that no harness documents;
- an opened directory making the app stop answering for good, other than by the cost of a scan declared above;
- the server log recording a body, query, headers or the contents of a document, or any part of another user's request.

Not in scope:

- what requires a program of the same user, root or an intermediary such as the Vite development server (see above);
- slowness or unavailability caused by another user of the machine with many connections;
- the limits declared in SPECS: “Declared limits of editing” (section 7) and the known limits of the protected paths (section 8);
- instructions found in the inspected files: the app does not execute them.

## Supported versions

Only the latest version of the main branch receives fixes.
