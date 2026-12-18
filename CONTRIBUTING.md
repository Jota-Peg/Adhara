# Contributing

Requirements and contracts are in [SPECS.md](SPECS.md); reader rules in [docs/reading-model.md](docs/reading-model.md); decisions in [docs/architecture.md](docs/architecture.md).

## Environment

Linux, Python 3.10+ and Node 22.12+ (only for build and tests). Chromium for the app window and for the interface tests. The backend uses only the Python standard library; the UI uses React, TypeScript and React Flow bundled locally. At the project root:

```sh
npm ci                 # installs/syncs dependencies (only when needed)
npm run format         # prettier --write (src, tests/ui and configs; does not format *.md)
npm run format:check   # what CI runs before the build
npm run build          # production build; checks TypeScript
npm test               # Python unittest
npm run test:ui        # Playwright; needs a prior build (npm run build), since the test backend serves dist/
npm run test:audit     # build + Python + interface, without the optional scenario
```

The Python tests cover scanner, evidence, paths, limits, persistence, exclusive creation, API and CLI; the interface tests (Playwright) cover flows with temporary files, canvas, navigation, themes and saved projects. `npm test` includes a temporary HTTP server: in sandboxed environments, local sockets may require permission. Do not remove checks to work around this restriction.

## Develop

Two sessions, with temporary state:

```sh
AAE_DEV=1 python3 server/main.py --port 47831 --state-dir /tmp/aae-dev-state
npm run dev
```

`AAE_DEV=1` makes the backend also accept the Host of the Vite development server (`127.0.0.1:5173` and `localhost:5173`); without it, those requests are refused. The backend refuses programs of other system users, but Vite forwards `/api` as your own process: while it is up, another user of the machine reaches the API through it. Develop with synthetic state and folders.

The development proxy in `vite.config.ts` points to port 47831, which is also the installation's default. If it is busy, use another free port on the backend and adjust the proxy locally; do not stop an unknown process and do not version the incidental port change.

## UI tests

- Playwright starts a separate backend on port 47839, with temporary state; the port must be free. `AAE_UI_PORT` changes the port, to run the suite in two checkouts at the same time. Do not use a personal installation as a fixture.
- The whole suite takes about 20 minutes on a desktop machine, one test at a time. Run it in the background, with the output written to a file (`npm run test:ui > output.log 2>&1`): an interrupted run can leave the test backend occupying the port.
- In CI (variable `CI` set), a failing test runs again up to twice; on your machine, a failure stays a failure. A test that depends on the machine's speed to set up the scenario repeats the sequence and, if the machine cannot keep up, records the annotation `not exercised` instead of failing.
- Each run creates its own temporary directory (`aae-ui-run-*`), with the state of that backend, its HOME (folder dialogs start there, never in the personal folders of whoever runs; the entries of the machine's `protected-paths.txt` lists, as `server/protected.py` reads them, are copied into the run's state, with the `~` resolved, and the protection still applies) and the synthetic fixtures: `playwright.config.ts` points `TMPDIR` to it, and `tests/ui/global-teardown.ts` deletes it at the end, failing the run if it cannot. A new spec creates its fixtures with `mkdtempSync(join(tmpdir(), …))`, never in a fixed `/tmp`, which would escape the run's directory.
- The browser comes from `AAE_CHROMIUM` (executable path), from the system Chromium (`/usr/bin/chromium` or `/usr/bin/chromium-browser`) or from the Playwright installation: `npx playwright install chromium` (without browser libraries: `npx playwright install --with-deps chromium`).
- A targeted run after the build: `npm run test:ui -- --grep 'open, inspect'`. It covers temporary fixtures, slow directory listing and compact window.
- Optional real copy scenario (“Optional run on a real directory copy”): reads a copy of a real project given by `AAE_REAL_COPY`; there is no default path. Without the variable, it is skipped with an explicit reason; a configured path that does not exist fails, instead of hiding a configuration error. The copy cannot be inside `AAE_PROTECTED_PATHS`. The test discovers the entry point (`AGENTS.md`/`CLAUDE.md`) and a reference from it, and compares a limited inventory of the copy before and after (type, size, mtime and SHA-256 within a budget; `.git` and `node_modules` without descending), without claiming that all files were audited: the JSON in `test-results/` records entries, bytes with hash and truncation.
- `AAE_PROTECTED_PATHS` (absolute paths separated by `:`) and `protected-paths.txt` in the state directory (default, the 1.0.0 one while it exists, and `--state-dir`) protect directories against creation, app state, the CLI's document snapshot (`freeze` and `audit --suite`) and editing; the tests configure both sources only with temporaries. The Python suite runs through `discover -s tests -t .` so that `tests/__init__.py` points `HOME` to a temporary and never reads the user's real state; always run the suite through `npm test`; an isolated module needs the same `discover -s tests -t .` (for example, with `-p test_x.py`), otherwise it loses the isolation.
- Language: part of the specs asserts the screen text in Portuguese and runs with `aae-lang=pt`, fixed in the `storageState` of `playwright.config.ts`. It is transitional: it goes away when those assertions move to English. Until then, they also check the Portuguese pack. The `storageState` only reaches the origin of the suite's server; a spec with its own server fixes the language with `page.addInitScript`, like `tests/ui/expected-observations.spec.ts`. A spec that needs a new profile, in English, uses `test.use({ storageState: { cookies: [], origins: [] } })`, like `tests/ui/language.spec.ts`.
- The first-run tour opens by itself in a profile without `localStorage['aae-tour']` and takes the focus: `playwright.config.ts` stores the key for the suite's pages, a spec with another storage uses `newProfile` from `tests/ui/helpers.ts` or sets the key in its `addInitScript`, and only `tests/ui/tour.spec.ts` starts without it.
- [CI](.github/workflows/ci.yml) runs `format:check`, build, Python and interface with temporary fixtures, excluding the optional scenario. A push or pull request that only changes `README.md` or `CHANGELOG.md` does not trigger CI. A versioned configuration does not prove a remote run.

## Propose a change

1. Check the Git state, preserve changes that are not yours and separate the change in a branch (`git switch -c work/description`) or worktree.
2. Change the source code, not `dist/` or an installed copy. Model changes update backend, types (`src/types.ts`), consumers and tests together.
3. Update the single source of the subject: requirement in SPECS, reader rule in `docs/reading-model.md`, CLI in `docs/cli.md`, usage in `docs/user-guide.md`, delivery in [CHANGELOG.md](CHANGELOG.md).
4. Low-impact documentation change: a review of links and diff is enough. Behavior change: exercise the affected real scenario. Do not widen the task with unrelated refactors or tests.
5. Comment only what the code, names and types do not say: the why of a decision that is not obvious, an invariant a change could break, the reference to an external format, the reason for a security check. Do not narrate what the line does or tell the history (what it was before, when it changed, who asked): that goes in the CHANGELOG and in Git. When you change the code, update or delete the comment the change invalidates; no comment is better than an outdated one. Comments are written in English, like the code and the UI source; `tests/test_comment_language.py` fails on a comment in `src/`, `server/` or `scripts/` with a Portuguese accented letter (ã, ç, é…).

Before opening a pull request:

- a bug fix comes with a test that fails without it;
- `npm run format:check`, `npm run build`, `npm test` and `npm run test:ui` pass;
- the comments the change touched are still true;
- a visible change has a short line in [CHANGELOG.md](CHANGELOG.md), under **Unreleased**, and the document that owns the subject is updated.

Contributions are accepted under the project's [MIT license](LICENSE), with no CLA or DCO.

### What to check by type of change

- **Theme:** dark fallback with no saved preference, switch to light, persistence after reload, canvas and dialogs.
- **Scanner:** evidence preserved, directed/inverse paths, limits, multiple roots and no writes to the roots.
- **Creation:** the preview does not write; an existing directory (even empty) is refused; the created directory comes out of the scan with no observations, in both languages, and the two sets of text have the same structure.
- **Interface (composition):** the screen by the [visual criteria](docs/visual-criteria.md): the question of each principle answered by looking at the screen, at 1536×960 and 749×396, none of the forms the criteria rule out and, for a new control, the place given by “Where a new control goes”.
- **Interface text:** the English phrase, with `t()`; `npm run i18n:check` with no item in (c); the screen in both languages (**More** menu › Português/English), with no raw `{parameter}` or cut-off text.
- **Editing:** without editing turned on in the most specific open project that contains the file, no save succeeds, not even from another window or with tampered state; each refusal ends by checking that the tree stayed identical (bytes, inode, mode, owner, group and time of each file) and that no `.aae-edit-*` is left; the hash conflict refuses; `unconfirmed` never becomes “nothing was saved”, and a success describes the bytes that are on disk; a save that waits for the folder lock does not hold up the other routes; every refusal of the route carries `code`; the CLI still has no command that writes. The editing tests (`tests/test_editing.py`, `tests/test_editing_http.py`) use only temporaries, with a fake `HOME`: the case of the home directory never uses the real one. In the interface, `tests/ui/editing-logic.spec.ts` covers the pure rules and `tests/ui/edit-*.spec.ts` the screen, checking the bytes on disk; what cannot be provoked (lost response, server error, slow read, node without hash) is simulated by interception, and the test says so, and `tests/ui/edit-server.spec.ts` really stops and restarts a server of its own.
- **Deletion and Git:** check that a one-time permit works only for the reviewed file and cannot be reused. Verify that committing a selection leaves other staged changes intact. Use temporary repositories (`tests/test_deletion.py`, `tests/test_git_changes.py`, `tests/ui/file-actions.spec.ts`).

## Commits

Before the commit, review the diff and the staged files and run the appropriate checks. The message follows [Conventional Commits](https://www.conventionalcommits.org/), in English:

```text
fix(editing): hold the temporary open until the save ends

Why the change was made, or what the diff does not show.
```

- **Summary:** `type(scope): what changes`, in the imperative, with no final period, up to 72 characters. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `style`, `ci`, `build`, `chore`, `revert`. The scope is optional and names the area (`editing`, `scanner`, `readme`).
- **Body:** optional, separated from the summary by a blank line. It says only what the diff does not show: the reason, the cause of a bug, an effect that is not visible in the code. It does not describe the diff or list what changed.
- **Size:** a simple change goes with the summary only. A subtle fix asks for a longer body, because it is what explains the code to whoever reads it later.

## Evidence and data

- Use temporary directories with synthetic content. Do not include credentials, `.env`, personal state, `workspace.json`, private documents, browser profiles, logs or dependencies.
- New evidence goes only in `test-results/`, ignored by Git. Screenshots and traces may contain the files shown. Do not write screenshots, logs or verification JSON in `docs/`.
- When citing a result (in the pull request or in the documentation), record date, revision, command, passed/failed/skipped and the limits of what was observed. Old results and screenshots are not current validation; a skipped scenario does not count as passed.
- The README screenshot is regenerated with `npm run build && node scripts/capture-readme.mjs`. The script opens a synthetic fixture on a temporary server and writes eight images to `test-results/readme/`: the Structure (`structure-*`), the map of the fixture's `docs/launch.md` with the “Broken reference” observation open in the inspector (`observation-*`), the Audit (`audit-*`) and the Context view of the fixture's root (`context-*`), each in the dark and light themes. The README uses `observation-dark.png` and `context-dark.png`: check them, then copy them to `docs/images/map-observation.png` and `docs/images/context.png`.

## Local installation

```sh
npm run build
python3 scripts/install.py
```

The installer writes outside the repository (`~/.local/share/adhara`, `~/.local/bin`, `~/.local/share/applications`), does not change desktop settings and preserves `state/` when reinstalling. After a frontend change, reload or reopen the window. After a backend change, the Python server already running keeps the old modules: identify that server (launcher, `server.json` in the installation's `state` folder, real process) before restarting it, and do not stop browsers or generic servers. `adhara --print-url` locates or starts the installed instance; it is not an inspection-only command.

## Language

The interface is written in English, directly in the code. Portuguese is an optional pack, `src/i18n/pt-BR.ts`, used by default for Portuguese browsers. The language switch on Home and in **More** overrides the default and stores the choice in `localStorage['aae-lang']`. Missing translations appear in English. The documentation, commit messages, identifiers, comments and docstrings are in English.

### Interface text

- Interface text (label, `title`, `aria-label`, `placeholder`, notice, count) is written in English, with `t()`, `plural()` or `rich()` from `src/i18n/`, in the place where it appears: there is no key or English dictionary.
- Nobody is obliged to touch the Portuguese pack. A new phrase without a translation appears in English, with no build or test error; whoever maintains Portuguese runs `npm run i18n:check` and completes the pack.
- The phrase goes whole and literal, with named parameters. Text assembled by concatenation, or passed in a variable, is not translated, and `i18n:check` points out the call.

```tsx
const { t, plural, rich } = useI18n(); // in the component: renders again when the language changes
t('Open project');
t('Open {name}', { name }); // a missing parameter, or one with another name, is a type error
plural(count, '{count} file', '{count} files'); // 1000 → "1,000 files" / "1.000 arquivos"
rich('Press <kbd>Ctrl+K</kbd> to search', { kbd: (chunks) => <kbd>{chunks}</kbd> });

import { t } from './i18n'; // outside a component (pure functions): the language active at the time of the call
```

- **Plural:** `plural(count, form1, formN, parameters?)`. `{count}` receives the number, and the form comes from `Intl.PluralRules`. In Portuguese only 1 is singular (“0 arquivos”).
- **Numbers:** a number passed as a parameter comes out in the format of the chosen language. For a number with no thousands separator (line, year), pass text: `String(line)`.
- **Dates and times:** `formatDate(value, style)` (from `useI18n()` or from `src/i18n`) writes a moment in this computer's time zone and in the language's format: `'date'` (11/07/2026; 07/11/2026), `'day-time'` (11/18 1:56 PM; 18/11 13:56) and `'time'` (9:05 AM; 09:05). No screen assembles a date by hand.
- **Rich text:** `<tag>…</tag>` in the phrase and one function per tag in `rich()`; a parameter of `rich()` also accepts an element. `t()` keeps only the tag's content, and the same phrase serves an `aria-label`.
- **Context:** only when the same English phrase needs two translations: `t('Open', { context: 'state' })`, which in the pack is `'[state] Open'`.
- **Re-rendering:** a component that shows text calls `useI18n()` or receives the text from its caller. `t`, `plural` and `rich` change identity with the language: include them in the dependencies of `useMemo` and `useCallback`.
- **Outside `t()`:** what does not change with the language, such as paths, file names, contract codes (`broken`, `outside-root`), shortcuts (`Ctrl+B`) and the name of each language in the selector, which always appears in its own language.
- **Tests:** `tests/ui/i18n.spec.ts` (core, pack and `i18n:check`), `tests/ui/language.spec.ts` (the language on screen, and no Portuguese in the English interface), `tests/ui/portuguese-source.spec.ts` (no Portuguese in the texts of `src/` outside the pack, no browser); the detector of the two, `tests/ui/portuguese.ts`, uses the pack itself as the inventory of Portuguese; `src/i18n/typecheck.ts` makes the build fail if the types of `t()` loosen.

### Portuguese pack

`src/i18n/pt-BR.ts` is a flat map, editable by hand: the English phrase exactly as the code writes it → the Portuguese phrase, grouped by area with comments.

```ts
'Open project': 'Abrir projeto',
'Open {name}': 'Abrir {name}',
'{count} file | {count} files': '{count} arquivo | {count} arquivos', // plural: each pair joined by ' | '
'[state] Open': 'Aberto', // context
```

- Keep every `{parameter}` and `<tag>` of the English phrase: `tests/ui/i18n.spec.ts` fails if the translation has others, because the screen would show broken text.
- `npm run i18n:check` (read-only) lists (a) phrases in the code without an entry, which appear in English; (b) entries the code no longer uses, ignored; (c) translations with different or malformed parameters or tags; (d) calls with a phrase or context that is not literal. It exits 0; `npm run i18n:check -- --strict` exits 1 if any list is not empty.
- Changing an English phrase in the code leaves the old entry orphaned and the new one untranslated; `i18n:check` shows both.

### Server text

The server writes only in English; there is no language option in the server or in the CLI. A phrase that can reach the interface (observation, signal or finding message, Compare scans notice, API refusal, restore error) is written with `say` from `server/texts.py`, with the literal phrase and named parameters:

```python
from texts import of, plural, say  # in modules also imported as a package: try `from .texts import …`

raise ValueError(say('Not a folder: {path}', path=path))
issue('manifest', say('Invalid manifest: {reason}', reason=of(exc)), source)  # of(exc): the phrase the exception was raised with
plural(count, 'An invalid mark … was ignored.', '{count} invalid marks … were ignored.')  # two forms, two phrases
```

- The value is a `str` with the finished English phrase, which the CLI, the `audit` report and the log write as it is. The API sends alongside it the template phrase and the parameters (`messagePhrase`, `errorPhrase`), and the interface looks up the template phrase in the `ptBRServer` block, at the end of `src/i18n/pt-BR.ts`, and then in the interface pack (`ptBR`).
- When writing or changing a server phrase, add or update its entry in that block, with the same `{parameters}`; a phrase that `ptBR` already has with the same Portuguese (the editing refusals, which the screen also says) is not repeated in the block, because `tests/ui/language.spec.ts` looks for each entry of `ptBR` only once in the bundle. `tests/test_server_texts.py` (in `npm test`) fails if a phrase is left without an entry, if the block has an entry the server does not say, if the parameters differ or if a Portuguese literal is left in `server/`. A phrase without an entry would appear in English on screen, with no error.
- A parameter that the phrase names cannot be `None` or another object: the interface would show the English phrase. The name `context` does not work as a parameter (`t()` reads it as context).
- The Portuguese of the block is what the pre-1.0, unpublished versions wrote: `tests/findings_before_english.py` and `tests/server_phrases_before_english.json` record what they wrote, and the tests that read them show what changed. The interface never reads a phrase that those versions kept in the state (a finding of a saved scan, the reason for a refused update): in Portuguese it appears as it came.
- Do not assemble a phrase by concatenation or with an f-string: the resulting `str` loses the template phrase and appears in English. A phrase inside another goes as a parameter (`reason=say(…)`), and the interface translates it by itself.
- A number goes as it is (`20000`); `number(5000)` writes `5,000`, which the interface writes again in its language (`5.000`).
- What the interface needs to read from an observation goes as a parameter of the phrase (even if it does not appear in it) or, in a signal, as a field: no screen looks for a datum inside a phrase.
- Text that only the CLI writes (help, `schema`, suite and snapshot validation) is an ordinary English literal, with no entry in the pack.
- A test that asserts a phrase asserts the English one; `tests/server_pack.py` (`portuguese`) gives what the interface in Portuguese shows for it, when the test wants to assert that too.

### Glossary

The same terms in both languages, in labels, messages and documentation. These stay the same in English and Portuguese: Skill, Hook, AGENTS.md, CLAUDE.md, SKILL.md, wikilink, frontmatter, symlink, snapshot.

| Portuguese | English | Note |
| --- | --- | --- |
| projeto (o que foi aberto) | project | “root” only in the CLI, in JSON and in technical text |
| pasta | folder | `directory` in the contract |
| projeto salvo; excluir × fechar | saved project; forget × close | close (Fechar) only takes it off the screen; forget takes it out of the app |
| projeto pai / projeto interno; nível | parent project / nested project; level | |
| Instruções (classe) / ponto de entrada (papel) | Instructions / entry point | both are `entry` in the contract |
| instruções próprias | own instructions | a folder with its own AGENTS.md or CLAUDE.md, the same words in the Structure and the map |
| vista; Mapa, Estrutura; Início | view; Map, Structure; Home | Home is the list of projects |
| explorador, inspetor, painel inferior | explorer, inspector, bottom panel | |
| Memória, Skill, Agente, Manifesto, Outros | Memory, Skill, Agent, Manifest, Other | file classes; Agent is a sub-agent (`agent` in the contract) |
| convenção do harness; Convenções: … | harness convention; Conventions: … | what a harness loads by itself; not the `scope` conventions between ancestor instruction files. The `agents-md` table is the AGENTS.md convention, not every harness that reads `AGENTS.md` |
| referência (o que está escrito) / relação (o que o app conta e desenha) | reference / relation | no “citation” or “connection” |
| cita / citado por | references / referenced by | |
| aponta para (a direção de uma referência: de quem a escreve para o destino) | points to | in a folder's map, the cards “Point to this folder” (what arrives from outside) and “This folder points to” (what leaves); the Structure column “points to” |
| origem / destino | source / target | |
| evidência | evidence | |
| observação (achado na CLI) | observation (finding) | `Issue` in the code |
| Problema / Aviso / Informativo | Problem / Warning / Info | |
| Auditoria | Audit | |
| esperada; Marcar como esperada | expected; Mark as expected | |
| referência ausente | broken reference | code `broken` |
| Caminho (ferramenta A→B); Traçar a partir daqui; Traçar até aqui | Trace; Trace from here; Trace to here | “path” is kept for the path of a file |
| passo (uma seta do Caminho); etapa (um arquivo do Caminho) | step; file of the trace | |
| Comparar leituras; leitura salva; Salvar a leitura atual | Compare scans; saved scan; Save current scan | `delta` and `reference` in the code |
| Reler; leitura parcial; lido em parte | Rescan; partial scan; partly read | the app's reading is a *scan*; what the model opens are *reads* |
| outro tipo; não lido; falha de leitura | other type; not read; read failure | why a file has no references of its own: a type the reader does not look into, a text a limit kept out, a file it could not read; the words of the Summary |
| Padrões | Patterns | cycles, repeated references and high fan-out, outside the count of observations; `signals` in the code |
| citados não encontrados | targets not found | targets the reader did not find, with the names without a file |
| Ver (detalhe, evidência, limites) | View | |
| Somente leitura | Read-only | |
| Nova arquitetura; prévia | New architecture; preview | |
| Localizado / Ausente / Fora dos projetos abertos / Em pasta não lida / Não seguido / Não verificado | Found / Missing / Outside open projects / In unread folder / Not followed / Unverified | state of a target |
