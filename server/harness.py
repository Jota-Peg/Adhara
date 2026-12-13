from __future__ import annotations

import functools
import hashlib
import json
import os
import posixpath
import re
import shlex

try:
    from .scope import _pattern, pattern_regex
    from .texts import say
except ImportError:
    from scope import _pattern, pattern_regex
    from texts import say

CLAUDE_MEMORY = ('CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md')
PLUGIN_MANIFEST = '.claude-plugin/plugin.json'
PLUGIN_FIELDS = ('commands', 'agents', 'skills', 'hooks', 'mcpServers', 'outputStyles', 'lspServers')
PLUGIN_FOLDERS = {'commands': ('commands', ('**/*.md',), True, 'replace'),
                  'agents': ('agents', (), True, 'replace'),
                  'skills': ('skills', ('*/SKILL.md', 'SKILL.md'), False, 'add'),
                  'outputStyles': ('output-styles', ('*.md',), True, 'replace')}
SETTINGS = ('.claude/settings.json', '.claude/settings.local.json')
LOCAL_SETTINGS = '.claude/settings.local.json'


LOADS = ('start', 'description', 'demand', 'config', 'never', 'unknown')
TRIGGERS = ('folder-read', 'paths', 'globs', 'model-decision', 'mention', 'invoke', 'listed')
REASONS = ('masked', 'claude-memory-present', 'below-cwd', 'no-trigger', 'cut', 'disabled', 'excluded', 'untrusted', 'undecided',
           'not-selected', 'no-description', 'wrong-extension', 'never-read', 'budget', 'not-start-folder', 'cited-past-cut', 'no-name',
           'above-repository', 'import-elsewhere')
GRADES = ('documented', 'code', 'observed', 'inferred')
LAYERS = ('system', 'developer')
READS = ('content', 'presence')
ANCHORS = ('cwd', 'repo', 'repo-cwd', 'disk-cwd', 'below', 'root', 'below-root', 'above-cwd', 'below-start', 'memory', 'plugin')
USER_BASES = ('claude', 'codex', 'agents', 'cursor', 'gemini')
MANAGED_BASES = ('claude-managed', 'codex-managed', 'cursor-managed')
LIMIT_UNITS = ('lines', 'bytes', 'chars', 'tokens', 'window')
LIMIT_SCOPES = ('file', 'chain', 'listing')
LIMIT_EFFECTS = ('cut', 'skip', 'demote', None)
CONDITIONS = {
    'not-excluded': 'no `claudeMdExcludes` pattern names the file',
    'no-paths': 'the frontmatter has no `paths`',
    'paths': 'the frontmatter has `paths`',
    'claude-fallback': ('`instructionFiles` lets AGENTS.md in, and no folder of the chain has CLAUDE.md, .claude/CLAUDE.md '
                        'or CLAUDE.local.md; a link counts as one, and whether one that `claudeMdExcludes` leaves out '
                        'counts is not known'),
    'no-claude-memory-here': 'its folder has none of CLAUDE.md, .claude/CLAUDE.md and CLAUDE.local.md',
    'memory-enabled': "the harness's memory is on",
    'selected-style': 'the output style is the one `outputStyle` selects',
    'model-invocable': 'the frontmatter has no `disable-model-invocation: true`',
    'has-name-description': 'the frontmatter has `name` and `description`',
    'has-description': 'the frontmatter has `description`',
    'unique-name': 'no file closer to the working folder, or of a preferred folder, declares the same name',
    'no-skills-folder': 'the plugin has no `skills/` folder and its plugin.json no `skills` key',
    'default-folder': 'the plugin.json does not set the key that replaces the folder (PLUGIN_FOLDERS)',
    'first-non-empty': 'the first of the patterns whose trimmed text is not empty: an empty file and one of spaces count alike',
    'one-per-folder': ('the first of the patterns, then of the fallback names (CODEX_CONFIG_LAYERS), that exists in its '
                       'folder; the others there are masked, even when it is empty'),
    'not-untrusted': ('the working folder is not marked untrusted in the user\'s config.toml; looking it up by the '
                      'repository root is inferred'),
    'trusted': 'the working folder is marked trusted in the user\'s config.toml; looking it up by the repository root is inferred',
    'not-system': 'not under `skills/.system`',
    'always-apply': 'the frontmatter has `alwaysApply: true`',
    'apply-globs': 'the frontmatter has `alwaysApply: false` and a `globs` that is not empty, with or without `description`',
    'apply-description': 'the frontmatter has `alwaysApply: false` and `description`, and no `globs` or an empty one',
    'apply-mention': 'the frontmatter has `alwaysApply: false`, no `description` and no `globs` or an empty one',
    'apply-unclear': ('the frontmatter has no `alwaysApply` of true or false, or a `globs` or `description` the reader '
                      'could not read'),
    'folder-scope': 'it applies only while working in the folder that holds it',
    'third-party-configs': 'the setting that includes third-party configurations is on (the default)',
    'workspace-trusted': 'the workspace is trusted',
    'app-only': 'the session runs in the App: the CLI does not read it',
    'cli-only': 'the session runs in the CLI: the App does not read it',
    'trigger-always-on': 'the frontmatter has `trigger: always_on`',
    'trigger-model-decision': 'the frontmatter has `trigger: model_decision` and `description`',
    'trigger-glob': 'the frontmatter has `trigger: glob` and `globs`',
    'trigger-manual': 'the frontmatter has `trigger: manual`',
    'no-valid-trigger': 'no frontmatter, or a `trigger` the harness does not know',
    'above-repository': 'the folder of the file is above the root of the repository of the working folder',
    'no-repository': 'the working folder is in no repository',
}
UNSEEN_CONDITIONS = frozenset({'third-party-configs', 'workspace-trusted', 'app-only', 'cli-only'})
UNKNOWNS = {
    'worktree-main-checkout': ('The repository root is a linked worktree: the harness also reads these names in the main '
                               'checkout (settings.local.json; skills, agents and commands when the worktree has no '
                               '.claude/skills), which is not read.'),
    'codex-root-markers': 'A config.toml sets project_root_markers to other than [".git"]: where the chain starts is not known.',
    'user-settings-default': 'The user settings of the harness are not read here: each counts as its default.',
    'cursor-rule-type': ('The frontmatter of these rules is a case the documentation leaves out, or one the reader could not '
                         'read: how they load is not known.'),
    'above-undocumented': 'Whether the harness reads these files from a folder above the opened one is not documented.',
    'below-undocumented': 'Whether the harness reads these files from a folder below the opened one is not documented.',
    'hook-output': ('These files have hooks whose output enters the context during the session (UserPromptSubmit at each prompt): '
                    'the app does not see it.'),
    'outside-repository-root': ('Whether the harness reads these files outside the repository root, where its documentation places them, '
                                'is not documented.'),
    'import-excluded': ('These files are imported from a folder the scope declaration leaves out (scope.exclude): they were not read, '
                        'so their size and their own imports are not known.'),
}
NOTES = {
    'order-one-tree': ('The order is the documented one, seen in one tree only; where the auto memory falls against '
                       'the rules and CLAUDE.local.md was not observed.'),
    'agents-md-plugin': 'AGENTS.md comes in through a built-in plugin, which may be turned off.',
    'session-env': 'The session environment (CLAUDE_CODE_DISABLE_AUTO_MEMORY, CLAUDE_CODE_DISABLE_CLAUDE_MDS) is not seen.',
    'cli-flags': 'Command-line flags (--add-dir, --settings, --plugin-dir, --setting-sources) are not seen.',
    'user-mcp': "The project's MCP servers (.mcp.json) are read; those in ~/.claude.json, the user's and each project's local ones, are not.",
    'installed-plugins': 'What the enabled plugins bring (skills, subagents, hooks, MCP servers) is not read.',
    'skill-tool': 'The skill listing exists only while the Skill tool is on.',
    'codex-overrides': 'Profiles and -c overrides are not seen.',
    'codex-system-skills': 'The system skills (skills/.system) are left out.',
    'cursor-order': 'No source gives the order of the start files.',
    'cursor-user-rules-account': 'User Rules and Team Rules live in the account.',
    'cursor-nested-claude': 'Nested CLAUDE.md, CLAUDE.local.md and .claude/rules are not documented for the editor.',
    'cursor-memory': 'No memory on disk is documented.',
    'cursor-third-party': ("Cursor runs Claude Code's hooks only while Settings → Agents → Third-Party Imports is on, as it is by "
                           "default; whether it reads the other files of Claude Code and Codex without it is not documented."),
    'antigravity-ide': ('This view follows the App and the CLI. For the IDE, the documentation names fewer global rules: '
                        '~/.gemini/AGENTS.md, ~/.gemini/GEMINI.md and ~/.gemini/config/rules.'),
    'antigravity-knowledge-items': 'Knowledge items are neither claimed present nor absent.',
    'antigravity-token-budget': 'Tokens are not counted, so the 20,000-token budget is not applied.',
    'antigravity-includes': 'Includes written @[label](path) are not expanded.',
}
NOTE_RULES = {
    'antigravity-ide': {'global-instructions': ('config/AGENTS.md', 'config/GEMINI.md')},
}


def note(code):
    return say(NOTES[code])


def unknown(code):
    return say(UNKNOWNS[code])


SETTINGS_OBSERVED_KEYS = ('hooks',)
CODEX_CONFIG_LAYERS = {'project_doc_fallback_filenames': ('user', 'managed', 'project'),
                       'project_doc_max_bytes': ('user', 'managed', 'project'),
                       'project_root_markers': ('user', 'managed')}
HOOK_CONTEXT_START = 'SessionStart'
HOOK_CONTEXT_SESSION = frozenset({'UserPromptSubmit', 'UserPromptExpansion', 'PostModelSwitch'})
FOREIGN_CONFIG_KEYS = {'cursor': {'claude-hooks': ('hooks',), 'user-claude-hooks': ('hooks',)}}
FOREIGN_HOOK_EVENTS = {'cursor': frozenset({'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop', 'SessionStart', 'SessionEnd', 'PreCompact',
                                            'UserPromptSubmit'})}

SOURCES = {
    'agents-md-site': 'https://agents.md',
    'cc-claude-md-managed': 'https://code.claude.com/docs/en/memory#deploy-organization-wide-claude-md',
    'cc-claude-md-user': 'https://code.claude.com/docs/en/claude-directory#ce-claude-md',
    'cc-rules-user': 'https://code.claude.com/docs/en/memory#user-level-rules',
    'cc-claude-md-project': 'https://code.claude.com/docs/en/memory#how-claude-md-files-load',
    'cc-claude-md-order': 'https://code.claude.com/docs/en/memory#how-claude-md-files-load',
    'cc-rules-unscoped': 'https://code.claude.com/docs/en/memory#set-up-rules',
    'cc-claude-md-local': 'https://code.claude.com/docs/en/memory#how-claude-md-files-load',
    'cc-agents-md': 'https://code.claude.com/docs/en/memory#when-claude-code-reads-agents-md',
    'cc-agents-md-setting': 'https://code.claude.com/docs/en/memory#choose-which-instruction-files-load',
    'cc-memory-index': 'https://code.claude.com/docs/en/memory#how-it-works',
    'cc-output-style-file': 'https://code.claude.com/docs/en/output-styles#create-a-custom-output-style',
    'cc-output-style-key': 'https://code.claude.com/docs/en/output-styles#change-your-output-style',
    'cc-output-style-send': 'https://code.claude.com/docs/en/output-styles#how-output-styles-work',
    'cc-skill-project': 'https://code.claude.com/docs/en/skills#load-skills-in-monorepos-and-subdirectories',
    'cc-skill-listing': 'https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short',
    'cc-skill-hidden': 'https://code.claude.com/docs/en/skills#control-who-invokes-a-skill',
    'cc-skill-user': 'https://code.claude.com/docs/en/skills#choose-where-skills-load',
    'cc-skill-managed': 'https://code.claude.com/docs/en/skills#choose-where-skills-load',
    'cc-skill-worktree': 'https://code.claude.com/docs/en/worktrees#what-worktrees-share-with-the-main-checkout',
    'cc-command-project': 'https://code.claude.com/docs/en/skills#choose-where-skills-load',
    'cc-command-user': 'https://code.claude.com/docs/en/claude-directory#ce-commands',
    'cc-agent-project': 'https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope',
    'cc-agent-user': 'https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope',
    'cc-agent-managed': 'https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope',
    'cc-rules-paths': 'https://code.claude.com/docs/en/memory#path-specific-rules',
    'cc-on-demand-size-limit': 'https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md',
    'cc-claude-md-nested': 'https://code.claude.com/docs/en/memory#how-claude-md-files-load',
    'cc-rules-nested': 'https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md',
    'cc-agents-md-nested': 'https://code.claude.com/docs/en/memory#when-claude-code-reads-agents-md',
    'cc-skill-nested': 'https://code.claude.com/docs/en/skills#load-skills-in-monorepos-and-subdirectories',
    'cc-memory-topics': 'https://code.claude.com/docs/en/memory#how-it-works',
    'cc-subagent-memory-project': 'https://code.claude.com/docs/en/sub-agents#enable-persistent-memory',
    'cc-subagent-memory-local': 'https://code.claude.com/docs/en/sub-agents#enable-persistent-memory',
    'cc-subagent-memory-user': 'https://code.claude.com/docs/en/sub-agents#enable-persistent-memory',
    'cc-settings-user': 'https://code.claude.com/docs/en/settings#settings-files-and-who-they-affect',
    'cc-settings-project': 'https://code.claude.com/docs/en/permissions#where-output-styles-hooks-and-local-settings-load-from',
    'cc-settings-local': 'https://code.claude.com/docs/en/permissions#where-output-styles-hooks-and-local-settings-load-from',
    'cc-settings-managed': 'https://code.claude.com/docs/en/managed-settings#deploy-a-managed-settings-file',
    'cc-mcp-project': 'https://code.claude.com/docs/en/mcp#project-scope',
    'cc-mcp-approvals': 'https://code.claude.com/docs/en/mcp#project-server-approvals-and-workspace-trust',
    'cc-hooks-context': 'https://code.claude.com/docs/en/hooks#add-context-for-claude',
    'cc-mcp-managed': 'https://code.claude.com/docs/en/managed-mcp#deploy-managed-mcp-json',
    'cc-agents-md-never': 'https://code.claude.com/docs/en/memory#when-claude-code-reads-agents-md',
    'cc-plugin-combine': 'https://code.claude.com/docs/en/plugins/manifest-reference#how-each-key-combines-with-its-default-location',
    'cc-plugin-layout': 'https://code.claude.com/docs/en/plugins/manifest-reference#standard-layout',
    'cc-plugin-skill-root': 'https://code.claude.com/docs/en/plugins/manifest-reference#standard-layout',
    'cc-plugin-agents-md-files': 'https://code.claude.com/docs/en/plugins/manifest-reference#path-only-fields',
    'cc-plugin-output-style': 'https://code.claude.com/docs/en/output-styles#frontmatter-reference',
    'cc-plugin-claude-md': 'https://code.claude.com/docs/en/plugins/manifest-reference#standard-layout',
    'global-agents-md': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/codex-home/src/instructions/mod.rs#L43-L66',
    'project-agents-md': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/core/src/agents_md.rs#L61-L69',
    'project-doc-fallback-filenames': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/core/src/agents_md.rs#L374-L398',
    'project-root-markers': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/core/src/agents_md.rs#L209-L223',
    'memory-summary': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/ext/memories/src/prompts.rs#L36-L52',
    'memory-switch': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/ext/memories/src/extension.rs#L49',
    'memory-doc': 'https://learn.chatgpt.com/docs/customization/memories.md',
    'skills-repo-agents': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/ext/skills/src/host_roots.rs#L244-L249',
    'skills-catalog-injection': 'https://learn.chatgpt.com/docs/build-skills.md',
    'skills-dot-codex': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/ext/skills/src/host_roots_tests.rs#L306-L350',
    'skills-user': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/ext/skills/src/host_roots.rs#L151-L170',
    'skills-admin-system': 'https://learn.chatgpt.com/docs/build-skills.md',
    'agents-toml': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/agent-roles/src/loader.rs#L74-L84',
    'config-layers-order': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/config/src/loader/mod.rs#L137-L147',
    'project-config-toml': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/config/src/loader/mod.rs#L104-L117',
    'managed-developer-instructions': 'https://learn.chatgpt.com/docs/config-file/config-reference.md',
    'hooks-json': 'https://learn.chatgpt.com/docs/hooks.md',
    'agents-md-below-cwd': 'https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/codex-rs/core/src/agents_md.rs#L10-L18',
    'ed-rules-project': 'https://docs.grok.com/build/agents-window/rules.md',
    'ed-rules-types': 'https://docs.grok.com/build/agents-window/rules.md',
    'ed-rules-inject': 'https://docs.grok.com/build/agents-window/rules.md',
    'ed-rules-globs': 'https://docs.grok.com/build/agents-window/rules.md',
    'ed-agentsmd': 'https://docs.grok.com/build/agents-window/help/customization/rules.md',
    'ed-agentsmd-nested': 'https://docs.grok.com/build/agents-window/rules.md',
    'ed-claudemd-root': 'https://docs.grok.com/build/agents-window/help/customization/rules.md',
    'ed-cursorrules-legacy': 'https://docs.grok.com/build/agents-window/help/customization/rules.md',
    'ed-skills-project': 'https://docs.grok.com/build/agents-window/skills.md',
    'ed-skills-context': 'https://docs.grok.com/build/agents-window/agent/prompting.md',
    'ed-skills-user': 'https://docs.grok.com/build/agents-window/skills.md',
    'ed-skills-compat': 'https://docs.grok.com/build/agents-window/skills.md',
    'ed-agents': 'https://docs.grok.com/build/agents-window/subagents.md',
    'ed-commands-user': 'https://docs.grok.com/build/agents-window/customize-cursor.md',
    'ed-commands-def': 'https://docs.grok.com/build/agents-window/reference/plugins.md',
    'ed-hooks': 'https://docs.grok.com/build/agents-window/hooks.md',
    'ed-hooks-enterprise': 'https://docs.grok.com/build/agents-window/hooks.md',
    'ed-hooks-claude': 'https://docs.grok.com/build/agents-window/reference/third-party-hooks.md',
    'ed-mcp': 'https://docs.grok.com/build/agents-window/mcp.md',
    'ed-permissions': 'https://docs.grok.com/build/agents-window/reference/permissions.md',
    'ed-sandbox': 'https://docs.grok.com/build/agents-window/reference/sandbox.md',
    'ed-ignore': 'https://docs.grok.com/build/agents-window/reference/ignore-file.md',
    'ed-indexingignore': 'https://docs.grok.com/build/agents-window/reference/ignore-file.md',
    'rules-ws-agents-gemini': 'https://antigravity.google/docs/rules/',
    'rules-ws-dotagents-agents-gemini': 'https://antigravity.google/docs/rules/',
    'rules-limits': 'https://antigravity.google/docs/rules/',
    'ide-agents-md-since': 'https://antigravity.google/docs/changelog/',
    'rules-ws-rules-dir': 'https://antigravity.google/docs/rules/',
    'rules-trigger-always_on': 'https://antigravity.google/docs/rules/',
    'rules-trigger-model_decision': 'https://antigravity.google/docs/rules/',
    'rules-trigger-glob': 'https://antigravity.google/docs/rules/',
    'rules-trigger-manual': 'https://antigravity.google/docs/rules/',
    'rules-global-standalone': 'https://antigravity.google/docs/rules/',
    'rules-global-modular': 'https://antigravity.google/docs/rules/',
    'rules-subfolders-not-loaded': 'https://antigravity.google/docs/customization-discovery/',
    'discovery-scan-depth': 'https://antigravity.google/docs/customization-discovery/',
    'discovery-parents': 'https://antigravity.google/docs/customization-discovery/#workspace-folders-and-parent-directories',
    'skills-ws': 'https://antigravity.google/docs/skills/',
    'skills-ws-body': 'https://antigravity.google/docs/skills/',
    'skills-global': 'https://antigravity.google/docs/customization-discovery/',
    'skills-home-agents': 'https://antigravity.google/docs/changelog/',
    'skills-cli-extra': 'https://antigravity.google/docs/customization-discovery/',
    'agents-ws': 'https://antigravity.google/docs/subagents/',
    'agents-global': 'https://antigravity.google/docs/subagents/',
    'workflows-legacy': 'https://antigravity.google/docs/migration/workflows-to-skills/',
    'hooks-ws': 'https://antigravity.google/docs/hooks/',
    'hooks-global': 'https://antigravity.google/docs/hooks/',
    'mcp-ws': 'https://antigravity.google/docs/mcp/',
    'mcp-global': 'https://antigravity.google/docs/mcp/',
    'config-repo-json': 'https://antigravity.google/docs/customization-discovery/',
    'config-global-json': 'https://antigravity.google/docs/sidecars/',
    'perm-cli-settings-file': 'https://antigravity.google/docs/settings/',
    'claude-md-not-native': 'https://antigravity.google/docs/migration/claude-code/',
    'cursor-rules-not-native': 'https://antigravity.google/docs/migration/cursor/',
}


def _limit(unit, value, scope, effect, grade):
    return {'unit': unit, 'value': value, 'scope': scope, 'effect': effect, 'grade': grade}


def _rule(name, patterns, anchor, load, grade, evidence, order=None, layer=None, limit=(), condition=(), trigger=None,
          reason=None, unknown=None, reach=None):
    runs = [item for item in evidence if item.startswith('test:')]
    source = runs[0] if grade == 'observed' else SOURCES[next(item for item in evidence if not item.startswith('test:'))]
    # A system folder is only listed: its files' content is never read.
    read = 'presence' if anchor.startswith('managed:') else 'content'
    return {'id': name, 'patterns': patterns, 'anchor': anchor, 'load': load, 'order': order, 'layer': layer, 'limit': limit,
            'condition': condition, 'trigger': trigger, 'reason': reason, 'unknown': unknown,
            'reach': load not in {'never', 'unknown'} if reach is None else reach, 'read': read, 'evidence': evidence,
            'source': source, 'grade': grade, 'from': None}


CLAUDE_MEMORY_SIZE = _limit('bytes', 4 * 1024 * 1024, 'file', 'skip', 'documented')
CLAUDE_ON_DEMAND = (_limit('chars', 40_000, 'file', 'cut', 'documented'),)
CLAUDE_SKILL_LISTING = (_limit('chars', 1536, 'file', 'cut', 'documented'), _limit('window', 0.01, 'listing', 'demote', 'documented'))
CLAUDE_MEMORY_INDEX = (_limit('lines', 200, 'file', 'cut', 'documented'), _limit('bytes', 25_000, 'file', 'cut', 'documented'))
CODEX_CATALOG = (_limit('chars', 1024, 'file', 'cut', 'code'), _limit('window', 0.02, 'listing', 'cut', 'documented'))
ANTIGRAVITY_RULE_LIMITS = (_limit('bytes', 24_000, 'file', None, 'documented'), _limit('tokens', 20_000, 'chain', 'demote', 'documented'))
CURSOR_RULE_FILES = ('.cursor/rules/**/*.mdc',)
ANTIGRAVITY_FOLDERS = ('.agents', '.agent', '_agents', '_agent')
ANTIGRAVITY_RULE_FILES = tuple(f'{folder}/rules/*.md' for folder in ANTIGRAVITY_FOLDERS)
ANTIGRAVITY_LEGACY = ('discovery-scan-depth',)
T1, T2, T3, T5, T6, T7, T8 = (f'test:claude-code:T{number}' for number in (1, 2, 3, 5, 6, 7, 8))
C1, C2, C3, C4, C5, C6, C7 = (f'test:codex:C{number}' for number in range(1, 8))

TABLES = {
    'agents-md': {'version': 2, 'label': 'AGENTS.md convention', 'tested': None, 'detect': {'at': 'root', 'any': ('AGENTS.md',)}, 'notes': (),
                  'rules': (
        _rule('instructions', ('AGENTS.md',), 'root', 'start', 'documented', ('agents-md-site',), order=10),
        _rule('nested-instructions', ('**/AGENTS.md',), 'below-root', 'demand', 'documented', ('agents-md-site',), trigger='folder-read'),
    )},
    'claude-code': {'version': 2, 'label': 'Claude Code', 'tested': '2.1.337',
                    'detect': {'at': 'root', 'any': ('CLAUDE.md', 'CLAUDE.local.md', '.claude/')},
                    'notes': ('order-one-tree', 'agents-md-plugin', 'session-env', 'cli-flags', 'user-mcp', 'installed-plugins', 'skill-tool'),
                    'rules': (
        _rule('managed-memory', ('CLAUDE.md',), 'managed:claude-managed', 'start', 'documented', ('cc-claude-md-managed',), order=10),
        _rule('user-memory', ('CLAUDE.md',), 'user:claude', 'start', 'documented', ('cc-claude-md-user',), order=20,
              limit=(CLAUDE_MEMORY_SIZE,), condition=('not-excluded',)),
        _rule('user-rules', ('rules/**/*.md',), 'user:claude', 'start', 'documented', ('cc-rules-user',), order=30, condition=('no-paths',)),
        _rule('memory', ('CLAUDE.md', '.claude/CLAUDE.md'), 'disk-cwd', 'start', 'documented', ('cc-claude-md-project', 'cc-claude-md-order', T1),
              order=(40, 1), limit=(CLAUDE_MEMORY_SIZE,), condition=('not-excluded',)),
        _rule('rules', ('.claude/rules/**/*.md',), 'disk-cwd', 'start', 'documented', ('cc-rules-unscoped', T1), order=(40, 2),
              condition=('no-paths', 'not-excluded')),
        _rule('local-memory', ('CLAUDE.local.md',), 'disk-cwd', 'start', 'documented', ('cc-claude-md-local', T1), order=(40, 3),
              limit=(CLAUDE_MEMORY_SIZE,), condition=('not-excluded',)),
        _rule('agents-md', ('AGENTS.md', '.claude/AGENTS.md'), 'disk-cwd', 'start', 'documented', ('cc-agents-md', 'cc-agents-md-setting', T2),
              order=(40, 4), condition=('claude-fallback', 'not-excluded')),
        _rule('auto-memory', ('MEMORY.md',), 'memory', 'start', 'observed', ('cc-memory-index', T5), order=50,
              limit=(_limit('lines', 200, 'file', 'cut', 'observed'), _limit('bytes', 25_000, 'file', 'cut', 'observed')),
              condition=('memory-enabled',)),
        _rule('output-style', ('.claude/output-styles/*.md',), 'repo-cwd', 'start', 'observed',
              ('cc-output-style-file', 'cc-output-style-key', 'cc-output-style-send', T7), layer='system', condition=('selected-style',)),
        _rule('user-output-style', ('output-styles/*.md',), 'user:claude', 'start', 'documented', ('cc-output-style-file',), layer='system',
              condition=('selected-style',)),
        _rule('managed-output-style', ('.claude/output-styles/*.md',), 'managed:claude-managed', 'start', 'documented', ('cc-output-style-file',),
              layer='system', condition=('selected-style',)),
        _rule('skills', ('.claude/skills/*/SKILL.md',), 'repo-cwd', 'description', 'observed',
              ('cc-skill-project', 'cc-skill-listing', 'cc-skill-hidden', 'cc-skill-worktree', T8), limit=CLAUDE_SKILL_LISTING,
              condition=('model-invocable',), unknown='worktree-main-checkout'),
        _rule('user-skills', ('skills/*/SKILL.md',), 'user:claude', 'description', 'documented', ('cc-skill-user',), limit=CLAUDE_SKILL_LISTING,
              condition=('model-invocable',)),
        _rule('managed-skills', ('.claude/skills/*/SKILL.md',), 'managed:claude-managed', 'description', 'documented', ('cc-skill-managed',),
              limit=CLAUDE_SKILL_LISTING, condition=('model-invocable',)),
        _rule('commands', ('.claude/commands/**/*.md',), 'repo-cwd', 'description', 'documented', ('cc-command-project', 'cc-skill-worktree'),
              unknown='worktree-main-checkout'),
        _rule('user-commands', ('commands/**/*.md',), 'user:claude', 'description', 'documented', ('cc-command-user',)),
        _rule('agents', ('.claude/agents/**/*.md',), 'repo-cwd', 'description', 'documented', ('cc-agent-project', 'cc-skill-worktree'),
              condition=('has-name-description', 'unique-name'), unknown='worktree-main-checkout'),
        _rule('user-agents', ('agents/**/*.md',), 'user:claude', 'description', 'documented', ('cc-agent-user',),
              condition=('has-name-description', 'unique-name')),
        _rule('managed-agents', ('.claude/agents/**/*.md',), 'managed:claude-managed', 'description', 'documented', ('cc-agent-managed',),
              condition=('has-name-description', 'unique-name')),
        _rule('path-rules', ('.claude/rules/**/*.md',), 'disk-cwd', 'demand', 'documented', ('cc-rules-paths', 'cc-on-demand-size-limit'),
              trigger='paths', limit=CLAUDE_ON_DEMAND, condition=('paths',)),
        _rule('user-path-rules', ('rules/**/*.md',), 'user:claude', 'demand', 'documented', ('cc-rules-user', 'cc-on-demand-size-limit'),
              trigger='paths', limit=CLAUDE_ON_DEMAND, condition=('paths',)),
        _rule('nested-memory', ('**/CLAUDE.md', '**/.claude/CLAUDE.md', '**/CLAUDE.local.md'), 'below', 'demand', 'observed',
              ('cc-claude-md-nested', 'cc-on-demand-size-limit', T3), trigger='folder-read', limit=CLAUDE_ON_DEMAND),
        _rule('nested-rules', ('**/.claude/rules/**/*.md',), 'below', 'demand', 'observed', ('cc-rules-nested', 'cc-on-demand-size-limit', T3),
              trigger='folder-read', limit=CLAUDE_ON_DEMAND, condition=('no-paths',)),
        _rule('nested-path-rules', ('**/.claude/rules/**/*.md',), 'below', 'demand', 'documented',
              ('cc-rules-paths', 'cc-rules-nested', 'cc-on-demand-size-limit'), trigger='paths', limit=CLAUDE_ON_DEMAND, condition=('paths',)),
        _rule('nested-agents-md', ('**/AGENTS.md',), 'below', 'demand', 'documented', ('cc-agents-md-nested',), trigger='folder-read',
              condition=('claude-fallback', 'no-claude-memory-here')),
        _rule('nested-skills', ('**/.claude/skills/*/SKILL.md',), 'below', 'demand', 'observed', ('cc-skill-nested', T8), trigger='folder-read'),
        _rule('memory-topics', ('*.md',), 'memory', 'demand', 'observed', ('cc-memory-topics', T5), trigger='listed', reach=False,
              condition=('memory-enabled',)),
        _rule('subagent-memory', ('.claude/agent-memory/*/MEMORY.md',), 'cwd', 'demand', 'documented', ('cc-subagent-memory-project',),
              trigger='invoke', limit=CLAUDE_MEMORY_INDEX, condition=('memory-enabled',)),
        _rule('local-subagent-memory', ('.claude/agent-memory-local/*/MEMORY.md',), 'cwd', 'demand', 'documented', ('cc-subagent-memory-local',),
              trigger='invoke', limit=CLAUDE_MEMORY_INDEX, condition=('memory-enabled',)),
        _rule('user-subagent-memory', ('agent-memory/*/MEMORY.md',), 'user:claude', 'demand', 'documented', ('cc-subagent-memory-user',),
              trigger='invoke', limit=CLAUDE_MEMORY_INDEX, condition=('memory-enabled',)),
        _rule('user-settings', ('settings.json',), 'user:claude', 'config', 'documented', ('cc-settings-user',)),
        _rule('settings', ('.claude/settings.json',), 'cwd', 'config', 'observed', ('cc-settings-project', 'cc-hooks-context', T6)),
        _rule('local-settings', ('.claude/settings.local.json',), 'cwd', 'config', 'observed', ('cc-settings-local', T6)),
        _rule('repo-local-settings', ('.claude/settings.local.json',), 'repo', 'config', 'observed', ('cc-settings-local', T6),
              unknown='worktree-main-checkout'),
        _rule('ancestor-settings', ('.claude/settings.json',), 'disk-cwd', 'never', 'observed', ('cc-settings-project', T6),
              reason='not-start-folder'),
        _rule('ancestor-local-settings', ('.claude/settings.local.json',), 'disk-cwd', 'never', 'observed', ('cc-settings-local', T6),
              reason='not-start-folder'),
        _rule('managed-settings', ('managed-settings.json', 'managed-settings.d/*.json'), 'managed:claude-managed', 'config', 'documented',
              ('cc-settings-managed',)),
        _rule('mcp', ('.mcp.json',), 'cwd', 'config', 'documented', ('cc-mcp-project', 'cc-mcp-approvals')),
        _rule('managed-mcp', ('managed-mcp.json',), 'managed:claude-managed', 'config', 'documented', ('cc-mcp-managed',)),
        _rule('never-agents', ('AGENTS.local.md', 'AGENTS.override.md', '.agents/**'), 'disk-cwd', 'never', 'documented', ('cc-agents-md-never',),
              reason='never-read'),
    )},
    'claude-plugin': {'version': 2, 'label': 'Claude Code plugin', 'tested': None,
                      'detect': {'at': 'folder', 'any': (PLUGIN_MANIFEST,)}, 'notes': (), 'rules': (
        _rule('skills', ('skills/*/SKILL.md',), 'plugin', 'description', 'documented', ('cc-plugin-combine', 'cc-plugin-layout')),
        _rule('root-skill', ('SKILL.md',), 'plugin', 'description', 'documented', ('cc-plugin-skill-root',), condition=('no-skills-folder',)),
        _rule('commands', ('commands/**/*.md',), 'plugin', 'description', 'documented', ('cc-plugin-combine',), condition=('default-folder',)),
        _rule('agents', ('agents/**/*.md',), 'plugin', 'description', 'documented', ('cc-plugin-agents-md-files', 'cc-plugin-combine'),
              condition=('default-folder',)),
        _rule('output-styles', ('output-styles/*.md',), 'plugin', 'start', 'documented', ('cc-plugin-output-style', 'cc-plugin-combine'),
              layer='system', condition=('default-folder', 'selected-style')),
        _rule('hooks', ('hooks/hooks.json',), 'plugin', 'config', 'documented', ('cc-plugin-layout',)),
        _rule('mcp', ('.mcp.json',), 'plugin', 'config', 'documented', ('cc-plugin-layout',)),
        _rule('never-memory', ('CLAUDE.md',), 'plugin', 'never', 'documented', ('cc-plugin-claude-md',), reason='never-read'),
    )},
    'codex': {'version': 1, 'label': 'Codex', 'tested': '0.174.0', 'detect': {'at': 'root', 'any': ('.codex/', 'AGENTS.override.md')},
              'notes': ('codex-overrides', 'codex-system-skills'), 'rules': (
        _rule('global-instructions', ('AGENTS.override.md', 'AGENTS.md'), 'user:codex', 'start', 'observed', ('global-agents-md', C5), order=10,
              condition=('first-non-empty',)),
        _rule('project-instructions', ('AGENTS.override.md', 'AGENTS.md'), 'repo-cwd', 'start', 'observed',
              ('project-agents-md', 'project-doc-fallback-filenames', 'project-root-markers', C1, C2, C3, C4), order=20,
              limit=(_limit('bytes', 32_768, 'chain', 'cut', 'observed'),), condition=('one-per-folder', 'not-untrusted'),
              unknown='codex-root-markers'),
        _rule('memory-summary', ('memories/memory_summary.md',), 'user:codex', 'start', 'inferred', ('memory-summary', 'memory-switch', C6),
              layer='developer', limit=(_limit('tokens', 2500, 'file', 'cut', 'code'),), condition=('memory-enabled',)),
        _rule('memory-index', ('memories/MEMORY.md',), 'user:codex', 'demand', 'inferred', ('memory-summary', 'memory-doc'),
              trigger='model-decision', condition=('memory-enabled',)),
        _rule('skills', ('.agents/skills/**/SKILL.md',), 'repo-cwd', 'description', 'observed', ('skills-repo-agents', 'skills-catalog-injection', C7),
              limit=CODEX_CATALOG, condition=('has-description',)),
        _rule('project-codex-skills', ('.codex/skills/**/SKILL.md',), 'repo-cwd', 'description', 'observed', ('skills-dot-codex', C7),
              limit=CODEX_CATALOG, condition=('has-description',)),
        _rule('user-skills', ('skills/**/SKILL.md',), 'user:agents', 'description', 'observed', ('skills-user', C7), limit=CODEX_CATALOG,
              condition=('has-description',)),
        _rule('legacy-user-skills', ('skills/**/SKILL.md',), 'user:codex', 'description', 'observed', ('skills-user', C7), limit=CODEX_CATALOG,
              condition=('has-description', 'not-system')),
        _rule('admin-skills', ('skills/**/SKILL.md',), 'managed:codex-managed', 'description', 'documented', ('skills-admin-system',),
              limit=CODEX_CATALOG, condition=('has-description',)),
        _rule('agents', ('.codex/agents/**/*.toml',), 'repo-cwd', 'description', 'code', ('agents-toml',), condition=('trusted',)),
        _rule('user-agents', ('agents/**/*.toml',), 'user:codex', 'description', 'code', ('agents-toml',)),
        _rule('managed-agents', ('agents/**/*.toml',), 'managed:codex-managed', 'description', 'inferred', ('agents-toml',)),
        _rule('user-config', ('config.toml',), 'user:codex', 'config', 'code', ('config-layers-order',)),
        _rule('project-config', ('.codex/config.toml',), 'repo-cwd', 'config', 'observed', ('project-config-toml', C4), condition=('trusted',)),
        _rule('managed-config', ('config.toml', 'requirements.toml'), 'managed:codex-managed', 'config', 'code',
              ('config-layers-order', 'managed-developer-instructions')),
        _rule('hooks', ('.codex/hooks.json',), 'repo-cwd', 'config', 'documented', ('hooks-json',), condition=('trusted',)),
        _rule('user-hooks', ('hooks.json',), 'user:codex', 'config', 'documented', ('hooks-json',)),
        _rule('managed-hooks', ('hooks.json',), 'managed:codex-managed', 'config', 'documented', ('hooks-json',)),
        _rule('below', ('**/AGENTS.md', '**/AGENTS.override.md'), 'below', 'never', 'observed', ('agents-md-below-cwd', C1), reason='below-cwd',
              reach=True),
    )},
    'cursor': {'version': 1, 'label': 'Cursor', 'tested': None, 'detect': {'at': 'root', 'any': ('.cursor/', '.cursorrules')},
               'notes': ('cursor-order', 'cursor-user-rules-account', 'cursor-nested-claude', 'cursor-memory',
                         'cursor-third-party'), 'rules': (
        _rule('rules-always', CURSOR_RULE_FILES, 'cwd', 'start', 'documented', ('ed-rules-project', 'ed-rules-types', 'ed-rules-inject'),
              condition=('always-apply',)),
        _rule('rules-globs', CURSOR_RULE_FILES, 'cwd', 'demand', 'documented', ('ed-rules-globs', 'ed-rules-types'), trigger='globs',
              condition=('apply-globs',)),
        _rule('rules-agent', CURSOR_RULE_FILES, 'cwd', 'demand', 'documented', ('ed-rules-types',), trigger='model-decision',
              condition=('apply-description',)),
        _rule('rules-manual', CURSOR_RULE_FILES, 'cwd', 'demand', 'documented', ('ed-rules-types',), trigger='mention', condition=('apply-mention',)),
        _rule('rules-unclear', CURSOR_RULE_FILES, 'cwd', 'unknown', 'documented', ('ed-rules-types',), condition=('apply-unclear',),
              unknown='cursor-rule-type'),
        _rule('rules-md', ('.cursor/rules/**/*.md',), 'cwd', 'never', 'documented', ('ed-rules-project',), reason='wrong-extension'),
        _rule('agents-md', ('AGENTS.md',), 'cwd', 'start', 'inferred', ('ed-agentsmd',)),
        _rule('nested-agents-md', ('**/AGENTS.md',), 'below', 'demand', 'documented', ('ed-agentsmd-nested',), trigger='folder-read'),
        _rule('claude-md', ('CLAUDE.md',), 'cwd', 'start', 'documented', ('ed-claudemd-root',)),
        _rule('cursorrules', ('.cursorrules',), 'cwd', 'start', 'inferred', ('ed-cursorrules-legacy',)),
        _rule('skills', ('.agents/skills/**/SKILL.md', '.cursor/skills/**/SKILL.md'), 'cwd', 'description', 'documented',
              ('ed-skills-project', 'ed-skills-context')),
        _rule('nested-skills', ('**/.agents/skills/**/SKILL.md', '**/.cursor/skills/**/SKILL.md'), 'below', 'description', 'documented',
              ('ed-skills-project', 'ed-skills-context'), condition=('folder-scope',)),
        _rule('user-skills', ('skills/**/SKILL.md',), 'user:agents', 'description', 'documented', ('ed-skills-user',)),
        _rule('user-skills-cursor', ('skills/**/SKILL.md',), 'user:cursor', 'description', 'documented', ('ed-skills-user',)),
        _rule('compat-skills', ('.claude/skills/*/SKILL.md', '.codex/skills/**/SKILL.md'), 'cwd', 'description', 'documented', ('ed-skills-compat',)),
        _rule('user-compat-skills', ('skills/*/SKILL.md',), 'user:claude', 'description', 'documented', ('ed-skills-compat',)),
        _rule('user-compat-skills-codex', ('skills/**/SKILL.md',), 'user:codex', 'description', 'documented', ('ed-skills-compat',)),
        _rule('agents', ('.cursor/agents/*.md', '.claude/agents/*.md'), 'cwd', 'description', 'documented', ('ed-agents',),
              condition=('unique-name',)),
        _rule('user-agents', ('agents/*.md',), 'user:cursor', 'description', 'documented', ('ed-agents',), condition=('unique-name',)),
        _rule('user-agents-claude', ('agents/*.md',), 'user:claude', 'description', 'documented', ('ed-agents',), condition=('unique-name',)),
        _rule('user-commands', ('commands/*.md',), 'user:cursor', 'demand', 'documented', ('ed-commands-user', 'ed-commands-def'), trigger='invoke'),
        _rule('hooks', ('.cursor/hooks.json',), 'cwd', 'config', 'documented', ('ed-hooks',), condition=('workspace-trusted',)),
        _rule('user-hooks', ('hooks.json',), 'user:cursor', 'config', 'documented', ('ed-hooks',)),
        _rule('managed-hooks', ('hooks.json',), 'managed:cursor-managed', 'config', 'documented', ('ed-hooks-enterprise',)),
        _rule('claude-hooks', ('.claude/settings.local.json', '.claude/settings.json'), 'cwd', 'config', 'documented', ('ed-hooks-claude',),
              condition=('third-party-configs',)),
        _rule('user-claude-hooks', ('settings.json',), 'user:claude', 'config', 'documented', ('ed-hooks-claude',),
              condition=('third-party-configs',)),
        _rule('mcp', ('.cursor/mcp.json',), 'cwd', 'config', 'documented', ('ed-mcp',)),
        _rule('user-mcp', ('mcp.json',), 'user:cursor', 'config', 'documented', ('ed-mcp',)),
        _rule('permissions', ('.cursor/permissions.json', '.cursor/sandbox.json', '.cursorignore'), 'cwd', 'config', 'documented',
              ('ed-permissions', 'ed-sandbox', 'ed-ignore')),
        _rule('indexing-ignore', ('.cursorindexingignore',), 'cwd', 'config', 'inferred', ('ed-indexingignore',)),
        _rule('user-permissions', ('permissions.json', 'sandbox.json'), 'user:cursor', 'config', 'documented', ('ed-permissions', 'ed-sandbox')),
    )},
    'antigravity': {'version': 1, 'label': 'Antigravity', 'tested': None,
                    'detect': {'at': 'root', 'any': ('GEMINI.md', '.agents/GEMINI.md', '.agents/rules/',
                                                     *(f'{folder}/{kind}/' for folder in ANTIGRAVITY_FOLDERS[1:] for kind in ('rules', 'skills')))},
                    'notes': ('antigravity-ide', 'antigravity-knowledge-items', 'antigravity-token-budget', 'antigravity-includes'), 'rules': (
        _rule('instructions', ('AGENTS.md', 'GEMINI.md', '.agents/AGENTS.md', '.agents/GEMINI.md'), 'repo-cwd', 'start', 'documented',
              ('rules-ws-agents-gemini', 'rules-ws-dotagents-agents-gemini', 'rules-limits', 'ide-agents-md-since'), limit=ANTIGRAVITY_RULE_LIMITS),
        _rule('rules-always', ANTIGRAVITY_RULE_FILES, 'repo-cwd', 'start', 'documented',
              ('rules-ws-rules-dir', 'rules-trigger-always_on', *ANTIGRAVITY_LEGACY), limit=ANTIGRAVITY_RULE_LIMITS, condition=('trigger-always-on',)),
        _rule('rules-decision', ANTIGRAVITY_RULE_FILES, 'repo-cwd', 'description', 'documented', ('rules-trigger-model_decision', *ANTIGRAVITY_LEGACY),
              condition=('trigger-model-decision',)),
        _rule('rules-glob', ANTIGRAVITY_RULE_FILES, 'repo-cwd', 'demand', 'documented', ('rules-trigger-glob', *ANTIGRAVITY_LEGACY), trigger='globs',
              condition=('trigger-glob',)),
        _rule('rules-manual', ANTIGRAVITY_RULE_FILES, 'repo-cwd', 'demand', 'documented', ('rules-trigger-manual', *ANTIGRAVITY_LEGACY),
              trigger='mention', condition=('trigger-manual', 'app-only')),
        _rule('rules-untriggered', ANTIGRAVITY_RULE_FILES, 'repo-cwd', 'never', 'documented', ('rules-ws-rules-dir', *ANTIGRAVITY_LEGACY),
              reason='no-trigger', condition=('no-valid-trigger',)),
        _rule('global-instructions', ('AGENTS.md', 'GEMINI.md', 'config/AGENTS.md', 'config/GEMINI.md'), 'user:gemini', 'start', 'documented',
              ('rules-global-standalone', 'rules-limits'), limit=ANTIGRAVITY_RULE_LIMITS),
        _rule('global-rules-always', ('config/rules/*.md',), 'user:gemini', 'start', 'documented', ('rules-global-modular', 'rules-trigger-always_on'),
              limit=ANTIGRAVITY_RULE_LIMITS, condition=('trigger-always-on',)),
        _rule('global-rules-decision', ('config/rules/*.md',), 'user:gemini', 'description', 'documented',
              ('rules-global-modular', 'rules-trigger-model_decision'), condition=('trigger-model-decision',)),
        _rule('global-rules-glob', ('config/rules/*.md',), 'user:gemini', 'demand', 'documented', ('rules-global-modular', 'rules-trigger-glob'),
              trigger='globs', condition=('trigger-glob',)),
        _rule('global-rules-manual', ('config/rules/*.md',), 'user:gemini', 'demand', 'documented', ('rules-global-modular', 'rules-trigger-manual'),
              trigger='mention', condition=('trigger-manual', 'app-only')),
        _rule('global-rules-untriggered', ('config/rules/*.md',), 'user:gemini', 'never', 'documented', ('rules-global-modular',),
              reason='no-trigger', condition=('no-valid-trigger',)),
        _rule('nested', ('**/AGENTS.md', '**/GEMINI.md'), 'below', 'never', 'documented', ('rules-subfolders-not-loaded',),
              reason='below-cwd', reach=True),
        _rule('skills', tuple(f'{folder}/skills/*/SKILL.md' for folder in ANTIGRAVITY_FOLDERS), 'repo-cwd', 'description', 'documented',
              ('skills-ws', 'skills-ws-body', *ANTIGRAVITY_LEGACY),
              limit=(_limit('lines', 800, 'file', 'cut', 'documented'), _limit('bytes', 46_080, 'file', 'cut', 'documented'))),
        _rule('user-skills', ('config/skills/*/SKILL.md',), 'user:gemini', 'description', 'documented', ('skills-global',)),
        _rule('user-skills-agents', ('skills/*/SKILL.md',), 'user:agents', 'description', 'documented', ('skills-home-agents',)),
        _rule('cli-skills', ('antigravity-cli/skills/*/SKILL.md', 'skills/*/SKILL.md'), 'user:gemini', 'description', 'documented',
              ('skills-cli-extra',), condition=('cli-only',)),
        _rule('agents', tuple(f'{folder}/agents/{tail}' for folder in ANTIGRAVITY_FOLDERS for tail in ('*.md', '*/agent.md')), 'repo-cwd',
              'description', 'documented', ('agents-ws', *ANTIGRAVITY_LEGACY)),
        _rule('user-agents', ('config/agents/*.md', 'config/agents/*/agent.md'), 'user:gemini', 'description', 'documented', ('agents-global',)),
        _rule('workflows', ('.agents/workflows/*.md',), 'repo-cwd', 'demand', 'documented', ('workflows-legacy',), trigger='invoke',
              limit=(_limit('chars', 12_000, 'file', None, 'documented'),)),
        _rule('user-workflows', ('config/global_workflows/*.md', 'config/workflows/*.md'), 'user:gemini', 'demand', 'documented',
              ('workflows-legacy',), trigger='invoke', limit=(_limit('chars', 12_000, 'file', None, 'documented'),)),
        _rule('hooks', ('.agents/hooks.json',), 'cwd', 'config', 'documented', ('hooks-ws',)),
        _rule('user-hooks', ('config/hooks.json',), 'user:gemini', 'config', 'documented', ('hooks-global',)),
        _rule('mcp', ('.agents/mcp_config.json',), 'cwd', 'config', 'documented', ('mcp-ws',)),
        _rule('user-mcp', ('config/mcp_config.json',), 'user:gemini', 'config', 'documented', ('mcp-global',)),
        _rule('config', ('.gemini/config.json',), 'repo', 'config', 'documented', ('config-repo-json',)),
        _rule('config-elsewhere', ('.gemini/config.json',), 'cwd', 'unknown', 'documented', ('config-repo-json',),
              unknown='outside-repository-root'),
        _rule('user-config', ('config/config.json',), 'user:gemini', 'config', 'documented', ('config-global-json',)),
        _rule('user-config-cli', ('antigravity-cli/settings.json',), 'user:gemini', 'config', 'documented', ('perm-cli-settings-file',),
              condition=('cli-only',)),
        _rule('never-foreign', ('CLAUDE.md', '.cursor/rules/**'), 'cwd', 'never', 'inferred', ('claude-md-not-native', 'cursor-rules-not-native'),
              reason='never-read'),
    )},
}


def _above(name, rule_id, anchors, load, grade, evidence, **options):
    patterns = tuple(dict.fromkeys(pattern for rule in TABLES[name]['rules'] if rule['anchor'] in anchors for pattern in rule['patterns']))
    return _rule(rule_id, patterns, 'above-cwd', load, grade, evidence, **options)


TABLES['claude-code']['rules'] += (
    _above('claude-code', 'above-repository', ('repo-cwd',), 'never', 'documented', ('cc-skill-project', 'cc-agent-project'),
           reason='above-repository', condition=('above-repository',)),
    _above('claude-code', 'above-unknown', ('cwd', 'repo-cwd'), 'unknown', 'documented', ('cc-mcp-project', 'cc-skill-project'),
           unknown='above-undocumented'),
)
TABLES['codex']['rules'] += (
    _above('codex', 'above-repository', ('repo-cwd',), 'never', 'code', ('project-root-markers', 'skills-repo-agents'),
           reason='above-repository', condition=('above-repository',)),
    _above('codex', 'above-project', ('repo-cwd',), 'never', 'observed', ('project-root-markers', C1), reason='not-start-folder',
           condition=('no-repository',)),
)
TABLES['cursor']['rules'] += (
    _above('cursor', 'above-unknown', ('cwd',), 'unknown', 'documented', ('ed-rules-project', 'ed-agentsmd', 'ed-claudemd-root', 'ed-mcp'),
           unknown='above-undocumented'),
)
TABLES['antigravity']['rules'] += (
    _rule('above-foreign', ('CLAUDE.md', '.cursor/rules/**'), 'above-cwd', 'never', 'inferred', ('claude-md-not-native', 'cursor-rules-not-native'),
          reason='never-read'),
    _rule('above-config', ('.gemini/config.json',), 'above-cwd', 'unknown', 'documented', ('config-repo-json',),
          unknown='outside-repository-root'),
    _above('antigravity', 'above-repository', ('repo-cwd', 'cwd'), 'never', 'documented', ('discovery-parents',), reason='above-repository',
           condition=('above-repository',)),
    _above('antigravity', 'above-workspace', ('repo-cwd', 'cwd'), 'never', 'documented', ('discovery-parents',), reason='not-start-folder',
           condition=('no-repository',)),
    _above('antigravity', 'above-unknown', ('cwd',), 'unknown', 'documented', ('hooks-ws', 'mcp-ws'), unknown='above-undocumented'),
)


def _beneath(name, rule_id, ids, load, grade, evidence, **options):
    owners, unread = {}, {}
    for rule in TABLES[name]['rules']:
        if rule['id'] in ids:
            group = unread if rule['reason'] == 'never-read' else owners
            for pattern in rule['patterns']:
                group.setdefault('**/' + pattern, rule['id'])
    rules = []
    for found, reason in ((unread, 'never-read'), (owners, 'below-cwd' if load == 'never' else None)):
        if found:
            rules.append({**_rule(rule_id if reason != 'never-read' else rule_id + '-never-read', tuple(found), 'below-start', load, grade,
                                  evidence, reason=reason, reach=load == 'never' and reason == 'below-cwd', **options), 'from': tuple(found.values())})
    return tuple(rules)


TABLES['claude-code']['rules'] += (
    *_beneath('claude-code', 'below-start-folder', ('output-style', 'agents', 'subagent-memory', 'local-subagent-memory', 'settings',
                                                    'local-settings', 'mcp', 'never-agents'), 'never', 'inferred',
             ('cc-agent-project', 'cc-output-style-file', 'cc-settings-project', 'cc-mcp-project')),
    *_beneath('claude-code', 'below-unknown', ('commands',), 'unknown', 'documented', ('cc-command-project', 'cc-skill-nested'),
             unknown='below-undocumented'),
)
TABLES['codex']['rules'] += (
    *_beneath('codex', 'below-start-folder', ('skills', 'project-codex-skills', 'agents', 'project-config', 'hooks'), 'never', 'inferred',
             ('skills-repo-agents', 'project-config-toml', 'hooks-json')),
)
TABLES['cursor']['rules'] += (
    *_beneath('cursor', 'below-unknown', tuple(rule['id'] for rule in TABLES['cursor']['rules'] if rule['anchor'] == 'cwd'), 'unknown',
             'documented', ('ed-rules-project', 'ed-mcp', 'ed-hooks'), unknown='below-undocumented'),
)
TABLES['antigravity']['rules'] += (
    *_beneath('antigravity', 'below-start-folder', tuple(rule['id'] for rule in TABLES['antigravity']['rules']
                                                        if rule['anchor'] in {'cwd', 'repo', 'repo-cwd'}), 'never', 'documented',
             ('rules-subfolders-not-loaded', 'discovery-parents')),
)
HARNESSES = tuple(TABLES)
INSTRUCTION_RULES = frozenset({'memory', 'local-memory', 'user-memory', 'managed-memory', 'nested-memory', 'agents-md', 'nested-agents-md',
                               'instructions', 'nested-instructions', 'global-instructions', 'project-instructions', 'below', 'claude-md',
                               'cursorrules', 'nested', 'import'})
_CONFIG_PATTERNS = tuple(pattern.split('/') for table in TABLES.values() for rule in table['rules'] for pattern in rule['patterns']
                         if '/' in pattern and pattern[:1] in {'.', '_'} and not rule['anchor'].startswith(('user:', 'managed:', 'plugin')))
# Excluding a harness configuration folder could hide files the session still loads.
CONFIG_FOLDERS = frozenset({PLUGIN_MANIFEST.split('/')[0]} | {parts[0] for parts in _CONFIG_PATTERNS})
_PLUGIN_PATTERNS = tuple(pattern.split('/') for table in TABLES.values() for rule in table['rules'] for pattern in rule['patterns']
                         if '/' in pattern and rule['anchor'].startswith('plugin'))
CONFIG_PATHS = tuple(sorted({tuple(parts[:end]) for parts in _CONFIG_PATTERNS for end in range(2, len(parts) + (parts[-1] == '**'))}
                            | {tuple(parts[:end]) for parts in _PLUGIN_PATTERNS for end in range(1, len(parts) + (parts[-1] == '**'))}))
INSTRUCTION_NAMES = frozenset(pattern.rsplit('/', 1)[-1] for table in TABLES.values() for rule in table['rules']
                              if rule['id'] in INSTRUCTION_RULES and rule['load'] != 'never' for pattern in rule['patterns'])
START_LINE_CUTS = frozenset(limit['value'] for table_ in TABLES.values() for rule in table_['rules'] if rule['load'] == 'start'
                            for limit in rule['limit'] if limit['unit'] == 'lines' and limit['effect'] == 'cut' and limit['scope'] == 'file')


def table(harness):
    return f'{harness}@{TABLES[harness]["version"]}'


def signature():
    data = {'tables': TABLES, 'pluginFolders': PLUGIN_FOLDERS, 'unseen': sorted(UNSEEN_CONDITIONS),
            'settingsObserved': SETTINGS_OBSERVED_KEYS, 'codexConfig': CODEX_CONFIG_LAYERS}
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def plugin_fields(data, locations):
    if not isinstance(data, dict):
        return []
    return [(route[0], value, offset) for route, value, offset in locations
            if route and route[0] in PLUGIN_FIELDS and (len(route) == 1 or len(route) == 2 and type(route[1]) is int) and value.strip()]


def plugin_folder(value, root=False):
    value = value.strip()
    if not value or value.startswith(('/', '~')) or '$' in value or re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', value) or any(c in value for c in '*?[]{}'):
        return None
    normalized = posixpath.normpath(value)
    if normalized == '.' and root:
        return normalized
    if normalized in {'.', '..'} or normalized.startswith('../'):
        return None
    try:
        _pattern(normalized, 'plugin')
    except ValueError:
        return None
    return normalized


def plugin_rules(data, fields, skills_folder):
    rules = {rule['id']: list(rule['patterns']) for rule in TABLES['claude-plugin']['rules']}
    keys = data if isinstance(data, dict) else {}
    for field, (rule, _, _, combine) in PLUGIN_FOLDERS.items():
        if combine == 'replace' and keys.get(field) is not None:
            rules[rule] = []
    if skills_folder or keys.get('skills') is not None:
        rules['root-skill'] = []
    for field, value, _ in fields:
        if field not in PLUGIN_FOLDERS:
            continue
        rule, below_folder, single, _ = PLUGIN_FOLDERS[field]
        folder = plugin_folder(value, root=field == 'skills')
        if folder is None:
            continue
        if single and folder.endswith('.md'):
            added = [folder]
        else:
            added = [tail if folder == '.' else f'{folder}/{tail}' for tail in below_folder]
        rules[rule] += [pattern for pattern in added if pattern not in rules[rule]]
    return {name: tuple(patterns) for name, patterns in rules.items()}


def hook_commands(data, locations):
    events = data.get('hooks') if isinstance(data, dict) else None
    if not isinstance(events, dict):
        return []
    offsets = {route: offset for route, _, offset in locations if len(route) == 6 and route[0] == 'hooks' and route[-1] == 'command'}
    result = []
    for event, groups in events.items():
        if not isinstance(groups, list):
            continue
        for index, group in enumerate(groups):
            hooks = group.get('hooks') if isinstance(group, dict) else None
            if not isinstance(hooks, list):
                continue
            matcher = group.get('matcher')
            for position, hook in enumerate(hooks):
                if not isinstance(hook, dict) or hook.get('type') != 'command' or not isinstance(hook.get('command'), str):
                    continue
                offset = offsets.get(('hooks', event, index, 'hooks', position, 'command'))
                if offset is not None and hook['command'].strip():
                    result.append((event, matcher if isinstance(matcher, str) and matcher else None, hook['command'], offset))
    return result


INTERPRETER = re.compile(r'(?:python[\d.]*|pypy[\d.]*|node|nodejs|bash|sh|zsh|dash|ksh|fish|deno|bun|bunx|ruby|perl|php|'
                         r'uv|uvx|npx|pnpx|pnpm|yarn|tsx|ts-node|pwsh|powershell)')
PACKAGE_RUNNER = {'npx', 'pnpx', 'bunx', 'uvx'}
WRAPPER = {'env': {'-u', '--unset', '-C', '--chdir'}, 'exec': {'-a'}, 'time': {'-f', '--format', '-o', '--output'},
           'nohup': set(), 'nice': {'-n', '--adjustment'}, 'timeout': {'-s', '--signal', '-k', '--kill-after'},
           'sudo': {'-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '--close-from',
                    '-D', '--chdir', '-r', '--role', '-t', '--type', '-T', '--command-timeout', '-U', '--other-user'},
           'command': set()}
ASSIGNMENT = re.compile(r'[A-Za-z_]\w*=')
SCRIPT = ('.py', '.sh', '.bash', '.zsh', '.fish', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.rb', '.pl', '.php', '.ps1')
SHELL = {'sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'}
SHORT_OPTIONS = re.compile(r'-[A-Za-z]+')
OPERATOR = re.compile(r'[();<>|&]+')
PROJECT_DIR = re.compile(r'\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR(?!\w))')
PLUGIN_ROOT = re.compile(r'\$(?:\{CLAUDE_PLUGIN_ROOT\}|CLAUDE_PLUGIN_ROOT(?!\w))')


def inline_code(name, token):
    if token in {'--eval', '--command', '--print'}:
        return True
    if name in {'pwsh', 'powershell'}:
        return token.lower() in {'-c', '-command', '-e', '-ec', '-encodedcommand'}
    if not SHORT_OPTIONS.fullmatch(token):
        return False
    letters = token[1:]
    if name in SHELL or name.startswith(('python', 'pypy')):
        return 'c' in letters
    return 'e' in letters or (name in {'node', 'nodejs', 'bun'} and letters == 'p') or (name == 'php' and 'r' in letters)


def program(tokens):
    index = 0
    while index < len(tokens):
        token = tokens[index]
        if ASSIGNMENT.match(token):
            index += 1
            continue
        wrapper = WRAPPER.get(os.path.basename(token))
        if wrapper is None:
            return index
        index += 1
        duration = os.path.basename(token) == 'timeout'
        while index < len(tokens) and (tokens[index].startswith('-') or duration):
            if not tokens[index].startswith('-'):
                duration = False
            elif tokens[index] in wrapper:
                index += 1
            index += 1
    return index


def hook_target(command, project, plugin=None):
    lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    try:
        tokens = list(lexer)
    except ValueError:
        return 'shell', None, None, False
    tokens = tokens[:next((index for index, token in enumerate(tokens) if OPERATOR.fullmatch(token)), len(tokens))]

    def expand(token):
        expanded = PLUGIN_ROOT.sub(lambda _: plugin, token) if plugin is not None else PROJECT_DIR.sub(lambda _: project, token)
        return expanded, '$' in expanded or '`' in expanded

    def found(token, expanded, direct):
        if plugin is not None and not PLUGIN_ROOT.search(token) and not expanded.startswith(('/', '~')):
            return 'variable', token, None, False
        path = expanded if expanded.startswith(('/', '~')) else posixpath.normpath(posixpath.join(project, expanded))
        return 'target', token, path, direct

    start = program(tokens)
    if start >= len(tokens):
        return 'none', None, None, False
    expanded, opaque = expand(tokens[start])
    if opaque:
        return 'variable', tokens[start], None, False
    name = os.path.basename(expanded)
    if not INTERPRETER.fullmatch(name):
        if '/' in expanded or expanded.endswith(SCRIPT):
            return found(tokens[start], expanded, True)
        return 'none', None, None, False
    package = name in PACKAGE_RUNNER
    script = slashed = variable = None
    operands = 0
    for token in tokens[start + 1:]:
        if inline_code(name, token):
            break
        if token.startswith('-'):
            continue
        operands += 1
        if operands == 1 and name in {'pnpm', 'yarn'} and token == 'dlx':
            package = True
            continue
        if package:
            package = False
            continue
        expanded, opaque = expand(token)
        if not opaque and (token.startswith('@') or ':' in token):
            continue
        candidate = (token, expanded, opaque)
        if expanded.endswith(SCRIPT):
            script = script or candidate
        elif '/' in expanded:
            slashed = slashed or candidate
        elif opaque:
            variable = variable or token
    chosen = script or slashed
    if chosen is None:
        return ('variable', variable, None, False) if variable else ('none', None, None, False)
    if chosen[2]:
        return 'variable', chosen[0], None, False
    return found(chosen[0], chosen[1], False)


def hook_evidence(event, matcher, command):
    return f'{event}[{matcher}]: {command}' if matcher else f'{event}: {command}'


IMPORT_HOPS = 4


def loaded_import(edge):
    if edge['resolvedBy'] is not None:
        return edge['resolvedBy'] == 'file'
    return edge['target'] == import_path(edge)


def import_path(edge):
    return os.path.abspath(os.path.join(os.path.dirname(edge['source']), os.path.expanduser(edge['raw'])))


def matches(patterns, relative):
    target = '/' + relative
    return any(compiled(pattern).fullmatch(target) for pattern in patterns)


@functools.lru_cache(maxsize=None)
def compiled(pattern):
    return re.compile(pattern_regex(pattern))


def cursor_type(fields):
    if fields.get('alwaysApply') is True:
        return 'always'
    if fields.get('alwaysApply') is not False:
        return 'unclear'
    globs, description = fields.get('globs', []), fields.get('description', False)
    if globs is None:
        return 'unclear'
    if globs:
        return 'globs'
    return 'unclear' if description is None else 'description' if description else 'mention'


def trigger_type(fields):
    trigger = fields.get('trigger')
    if trigger == 'always_on' or trigger == 'manual':
        return trigger
    if trigger == 'glob' and fields.get('globs', []) is None:
        return 'unclear'
    if trigger == 'model_decision' and fields.get('description') is True or trigger == 'glob' and fields.get('globs'):
        return trigger
    return 'none'


SELECTORS = {
    'no-paths': lambda fields: 'paths' not in fields,
    'paths': lambda fields: 'paths' in fields,
    'always-apply': lambda fields: cursor_type(fields) == 'always',
    'apply-globs': lambda fields: cursor_type(fields) == 'globs',
    'apply-description': lambda fields: cursor_type(fields) == 'description',
    'apply-mention': lambda fields: cursor_type(fields) == 'mention',
    'apply-unclear': lambda fields: cursor_type(fields) == 'unclear',
    'trigger-always-on': lambda fields: trigger_type(fields) == 'always_on',
    'trigger-model-decision': lambda fields: trigger_type(fields) == 'model_decision',
    'trigger-glob': lambda fields: trigger_type(fields) == 'glob',
    'trigger-manual': lambda fields: trigger_type(fields) == 'manual',
    'no-valid-trigger': lambda fields: trigger_type(fields) == 'none',
}


def always_loaded(model):
    try:
        from . import context, scanner
    except ImportError:
        import context
        import scanner
    conventions = model['stats'].get('conventions') or {}
    if not conventions.get('enabled'):
        return {}
    model = scanner.opened_only(model)
    roots = [root['path'] for root in model['roots']]
    status = {node['id']: node['status'] for node in model['nodes']}
    result = {}
    for item in conventions.get('harnesses', []):
        name = item['id']
        found = [root for root in roots if root in item['detected']]
        if not found:
            continue
        files, seen, complete, unknown = [], set(), True, []
        for root in found:
            answer = context.resolve(model, name, root)
            complete = complete and answer['totals']['start']['complete']
            unknown += [notice['code'] for notice in answer['unknown'] if notice['code'] not in unknown]
            for entry in answer['start']:
                if (entry['node'] is None or entry['node'] in seen or 'hook' in entry or context.undocumented(entry)
                        or 'via' in entry and status.get(entry['node']) != 'resolved'):
                    continue
                seen.add(entry['node'])
                files.append({'node': entry['node'], 'source': 'import' if 'via' in entry else 'convention',
                              **({'via': entry['via']['importedBy']} if 'via' in entry else {'rule': entry['rule']})})
        result[name] = {'table': table(name), 'files': files, 'complete': complete, 'unknown': unknown}
    return result
