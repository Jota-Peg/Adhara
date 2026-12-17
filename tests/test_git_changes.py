import contextlib
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import git_changes
from editing import Refusal
from git_changes import available, changes, commit
from protected import ENVIRONMENT, configure_state_dir, default_state_dir
from scanner import scan

GIT = shutil.which('git')


@unittest.skipIf(GIT is None, 'git is not installed')
class Fixture:
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-git-changes-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.home.mkdir()
        environment = {key: value for key, value in os.environ.items()
                       if key != ENVIRONMENT and not key.startswith('GIT_') and key != 'XDG_CONFIG_HOME'}
        environment['HOME'] = str(self.home)
        variables = patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        (self.home / '.gitconfig').write_text('[user]\n\tname = Test Person\n\temail = person@example.com\n'
                                              '[init]\n\tdefaultBranch = main\n')
        self.state = self.base / 'state'
        self.state.mkdir()
        configure_state_dir(self.state)
        self.addCleanup(configure_state_dir, None)
        self.states = [self.state, default_state_dir().resolve()]
        self.markers = self.base / 'markers'
        self.markers.mkdir()
        self.repo = self.base / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        self.write('AGENTS.md', '# Agents\n[A](docs/a.md)\n')
        self.write('docs/a.md', '# A\n')
        self.write('docs/b.md', '# B\n')
        self.write('docs/keep.md', '# Keep\n')
        self.write('code.py', 'print(1)\n')
        self.write('.gitignore', 'ignored.md\n')
        self.git('add', '-A')
        self.git('commit', '-q', '-m', 'Start')

    def git(self, *args, cwd=None, check=True):
        environment = dict(os.environ, GIT_CONFIG_NOSYSTEM='1', GIT_OPTIONAL_LOCKS='0')
        done = subprocess.run([GIT, *args], cwd=cwd or self.repo, env=environment, capture_output=True,
                              stdin=subprocess.DEVNULL, check=False)
        if check and done.returncode:
            raise AssertionError(done.stderr.decode())
        return done.stdout.decode()

    def write(self, relative, text, root=None):
        path = (root or self.repo) / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def changes(self, root=None, roots=None):
        root = root or self.repo
        return changes(scan([str(item) for item in roots or [root]]), str(root), self.states)

    def commit(self, paths, message='Update docs', root=None, roots=None, revision=None):
        root = root or self.repo
        model = scan([str(item) for item in roots or [root]])
        if revision is None:
            revision = changes(model, str(root), self.states)['revision']
        return commit(model, str(root), self.states, revision, [str(path) for path in paths], message)

    def listed(self, result):
        return {Path(item['path']).relative_to(self.repo).as_posix(): item['status'] for item in result['files']}

    def head(self, repo=None):
        return self.git('rev-parse', 'HEAD', cwd=repo).strip()

    def snapshot(self, repo=None):
        repo = repo or self.repo
        index = repo / '.git' / 'index'
        return (self.git('for-each-ref', cwd=repo), self.git('rev-parse', '--symbolic-full-name', 'HEAD', cwd=repo, check=False),
                index.read_bytes() if index.exists() else None, self.git('status', '--porcelain=v2', '-uall', cwd=repo))

    def assertRefused(self, code, call, repo=None):
        before = self.snapshot(repo)
        with self.assertRaises(Refusal) as caught:
            call()
        self.assertEqual(caught.exception.code, code, str(caught.exception))
        self.assertTrue(str(caught.exception))
        self.assertEqual(self.snapshot(repo), before)
        self.assertFalse((repo or self.repo).joinpath('.git', 'index.lock').exists())
        return caught.exception

    def spy(self, name):
        marker = self.markers / name
        script = self.base / f'spy-{name}.sh'
        script.write_text(f'#!/bin/sh\ntouch "{marker}"\ncat\nexit 0\n')
        script.chmod(0o755)
        return script, marker


class DetectionTests(Fixture, unittest.TestCase):
    def test_available_reads_the_disk_and_never_runs_git(self):
        plain = self.base / 'plain'
        plain.mkdir()
        self.git('worktree', 'add', '-q', str(self.base / 'tree'), '-b', 'feature')
        forbidden = AssertionError('available ran a program')
        with patch('subprocess.run', side_effect=forbidden), patch('subprocess.Popen', side_effect=forbidden):
            self.assertTrue(available(str(self.repo)))
            self.assertTrue(available(str(self.repo / 'docs')))
            self.assertTrue(available(str(self.base / 'tree')))
            self.assertFalse(available(str(plain)))
            self.assertFalse(available(str(self.repo / '.git')))
            self.assertFalse(available('relative/path'))

    def test_a_folder_outside_any_repository_is_refused(self):
        plain = self.base / 'plain'
        plain.mkdir()
        (plain / 'AGENTS.md').write_text('# Plain\n')
        with self.assertRaises(Refusal) as caught:
            changes(scan([str(plain)]), str(plain), self.states)
        self.assertEqual(caught.exception.code, 'git-not-repository')

    def test_a_root_that_is_not_an_open_project_is_refused(self):
        with self.assertRaises(Refusal) as caught:
            changes(scan([str(self.repo)]), str(self.repo / 'docs'), self.states)
        self.assertEqual(caught.exception.code, 'not-in-workspace')


class ListingTests(Fixture, unittest.TestCase):
    def test_status_lists_only_labels_and_does_not_read_document_bodies_for_the_review(self):
        from workspace import Workspace
        project = Workspace(self.state)
        root = str(self.repo)
        self.write('docs/keep.md', 'Keep staged')
        self.git('add', 'docs/keep.md')
        self.write('docs/a.md', 'Local change')
        self.write('code.py', 'Outside the list')
        self.write('ignored.md', 'Ignored')
        self.write('new.md', 'New')
        (self.repo / 'docs/b.md').unlink()
        before = self.snapshot()
        self.assertRefused('not-in-workspace', lambda: project.git_status(root))
        project.open(root)
        with patch.object(git_changes, '_content', wraps=git_changes._content) as content:
            labels = project.git_status(root)
            self.assertEqual(content.call_count, 3)
            self.assertTrue(all(call.kwargs.get('metadata_only') for call in content.call_args_list))
        self.assertEqual(set(labels), {'files'})
        self.assertEqual(self.listed(labels), {'docs/keep.md': 'modified', 'docs/a.md': 'modified',
                                               'docs/b.md': 'deleted', 'new.md': 'added'})
        self.assertEqual([Path(item['path']).name for item in labels['files'] if item['staged']], ['keep.md'])
        self.assertEqual(labels['files'], project.git_changes(root)['files'])
        self.assertEqual(before, self.snapshot())
        self.assertNotIn('editing', project.state)

    def test_slow_background_status_releases_workspace_lock_and_drops_results_after_close(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        from workspace import Workspace
        project = Workspace(self.state)
        root = str(self.repo)
        project.open(root)
        started, proceed = Event(), Event()

        def slow(*args):
            started.set()
            self.assertTrue(proceed.wait(5))
            return {'files': []}

        with patch.object(git_changes, 'status', side_effect=slow), ThreadPoolExecutor(1) as pool:
            pending = pool.submit(project.git_status, root)
            try:
                self.assertTrue(started.wait(3))
                self.assertTrue(project.lock.acquire(timeout=1))
                try:
                    project.close(root)
                finally:
                    project.lock.release()
            finally:
                proceed.set()
            with self.assertRaises(Refusal) as refused:
                pending.result(3)
            self.assertEqual(refused.exception.code, 'not-in-workspace')

    def test_suggestions_match_the_whole_edit_and_never_change_commit_eligibility(self):
        doc = self.repo / 'docs/a.md'
        removed = self.repo / 'docs/b.md'
        existing = self.repo / 'docs/keep.md'
        draft = self.repo / 'AGENTS.md'
        model = scan([str(self.repo)])

        def digest(file):
            return hashlib.sha256(file.read_bytes()).hexdigest()

        recent = {str(file): {'before': digest(file)} for file in [doc, removed, existing, draft]}
        doc.write_text('Saved here')
        removed.unlink()
        existing.write_text('Staged elsewhere')
        self.git('add', 'docs/keep.md')
        draft.write_text('Changed before the app opened')
        recent[str(draft)]['before'] = digest(draft)
        draft.write_text('Another save')
        for file in [doc, removed, existing, draft]:
            recent[str(file)]['after'] = digest(file) if file.exists() else None

        def suggested():
            listing = changes(model, str(self.repo), self.states, recent)
            manual = changes(model, str(self.repo), self.states)
            self.assertEqual(listing['revision'], manual['revision'])
            self.assertEqual(self.listed(listing), self.listed(manual))
            self.assertFalse(any(item.get('suggested') for item in manual['files']))
            return {item['path'] for item in listing['files'] if item.get('suggested')}

        self.assertEqual(suggested(), {str(doc), str(removed)})
        doc.chmod(0o755)
        self.assertEqual(suggested(), {str(removed)})
        doc.chmod(0o644)
        doc.write_text('Changed again elsewhere')
        removed.write_text('Recreated')
        self.assertEqual(suggested(), set())
        self.git('add', 'docs/a.md')
        recent[str(doc)]['after'] = digest(doc)
        self.assertEqual(suggested(), set())

    def test_lists_modified_added_and_deleted_documents_only(self):
        self.write('docs/a.md', '# A changed\n')
        (self.repo / 'docs' / 'b.md').unlink()
        self.write('docs/c.md', '# C\n')
        self.write('.claude/settings.json', '{}\n')
        self.write('code.py', 'print(2)\n')
        self.write('notes.txt', 'text\n')
        self.write('ignored.md', '# Ignored\n')
        self.write('node_modules/pkg/x.md', '# Dependency\n')
        (self.repo / 'link.md').symlink_to(self.repo / 'docs' / 'a.md')
        result = self.changes()
        self.assertEqual(result['branch'], 'main')
        self.assertRegex(result['revision'], r'^[0-9a-f]{64}$')
        self.assertEqual(self.listed(result), {'docs/a.md': 'modified', 'docs/b.md': 'deleted', 'docs/c.md': 'added',
                                               '.claude/settings.json': 'added'})

    def test_count_outside_review_is_scoped_anonymous_and_independent_of_selection(self):
        self.assertEqual(self.changes()['otherChanges'], 0)
        doc = self.write('docs/a.md', '# Updated\n')
        self.write('code.py', 'print(2)\n')
        self.git('add', 'code.py')
        self.write('docs/notes.txt', 'private\n')
        self.write('ignored.md', 'ignored\n')
        result = self.changes()
        self.assertEqual(result['otherChanges'], 2)
        self.assertEqual(self.listed(result), {'docs/a.md': 'modified'})
        self.assertNotIn('code.py', str(result))
        self.assertNotIn('notes.txt', str(result))
        self.assertEqual(self.changes(self.repo / 'docs')['otherChanges'], 1)
        self.commit([doc], revision=result['revision'])
        self.assertEqual(self.changes()['otherChanges'], 2)
        self.assertEqual(self.changes()['files'], [])
        self.assertEqual(self.git('diff', '--cached', '--name-only'), 'code.py\n')
        self.assertEqual(self.git('show', ':code.py'), 'print(2)\n')

    def test_a_partial_clone_stays_local_when_a_blob_is_missing(self):
        # Use a local copy as the promisor so the test never needs network access.
        upstream = self.base / 'upstream'
        self.git('clone', '--bare', '--no-local', '-q', str(self.repo), str(upstream))
        self.git('config', 'remote.origin.url', str(upstream))
        self.git('config', 'remote.origin.promisor', 'true')
        self.git('config', 'protocol.file.allow', 'always')
        blob = self.git('rev-parse', 'HEAD:docs/a.md').strip()
        path = self.write('docs/a.md', 'Revised')
        revision = self.changes()['revision']
        objects = self.repo / '.git' / 'objects'
        (objects / blob[:2] / blob[2:]).unlink()
        packs = set((objects / 'pack').iterdir())
        model = scan([str(self.repo)])
        hints = {str(path): {'before': hashlib.sha256(b'# A\n').hexdigest(),
                             'after': hashlib.sha256(path.read_bytes()).hexdigest()}}
        labels = git_changes.status(model, str(self.repo), self.states)
        self.assertEqual(self.listed(labels), {'docs/a.md': 'modified'})
        self.assertEqual(set((objects / 'pack').iterdir()), packs)
        listing = changes(model, str(self.repo), self.states, hints)
        self.assertEqual(self.listed(listing), {'docs/a.md': 'modified'})
        self.assertNotIn('suggested', listing['files'][0])
        with self.assertRaises(Refusal) as refused:
            git_changes.preview(model, str(self.repo), self.states, revision, str(path))
        self.assertEqual(refused.exception.code, 'git-missing-blob')
        self.assertEqual(set((objects / 'pack').iterdir()), packs)

    def test_the_listing_does_not_write_to_the_repository(self):
        self.write('docs/a.md', '# A changed\n')
        index = self.repo / '.git' / 'index'
        before = (index.read_bytes(), index.stat().st_mtime_ns)
        self.changes()
        self.assertEqual((index.read_bytes(), index.stat().st_mtime_ns), before)

    def test_unusual_names_are_listed_and_committed(self):
        name = 'docs/nota com espaço "x".md'
        path = self.write(name, '# Nota\n')
        self.assertEqual(self.listed(self.changes()), {name: 'added'})
        self.commit([path])
        self.assertEqual(self.git('show', f'HEAD:{name}'), '# Nota\n')
        self.assertEqual(self.changes()['files'], [])

    def test_preview_distinguishes_staged_content_from_later_edits(self):
        a = self.repo / 'docs/a.md'
        old = a.read_text()

        def preview():
            return git_changes.preview(scan([str(self.repo)]), str(self.repo), self.states,
                                       self.changes()['revision'], str(a))

        a.write_text('staged')
        self.git('add', 'docs/a.md')
        self.assertEqual(preview(), {'before': old, 'staged': 'staged', 'after': 'staged'})
        a.write_text('later')
        self.assertEqual(preview(), {'before': old, 'staged': 'staged', 'after': 'later'})
        a.write_bytes(b'binary\x00')
        self.git('add', 'docs/a.md')
        a.write_text('clean')
        self.assertEqual(preview(), {'unavailable': True})
        self.git('rm', '--cached', '-f', 'docs/a.md')
        self.assertEqual(preview(), {'before': old, 'staged': '', 'after': 'clean'})

    def test_preview_uses_only_the_reviewed_file_and_head(self):
        a, b, new = (self.repo / f'docs/{name}.md' for name in ('a', 'b', 'new'))
        old = a.read_text()
        deleted = b.read_text()
        a.write_text('revised')
        b.unlink()
        new.write_text('created')
        model = scan([str(self.repo)])
        review = self.changes()
        def preview(path):
            return git_changes.preview(model, str(self.repo), self.states, review['revision'], str(path))
        self.assertEqual(preview(a), {'before': old, 'after': 'revised'})
        self.assertEqual(preview(b), {'before': deleted, 'after': ''})
        self.assertEqual(preview(new), {'before': '', 'after': 'created'})
        self.assertRefused('git-stale', lambda: preview(self.repo / '.git' / 'config'))
        a.write_text('later')
        self.assertRefused('git-stale', lambda: preview(a))

    def test_non_project_gitfile_and_hardlinks_are_not_used(self):
        path = self.repo / 'alias.md'
        os.link(self.repo / 'docs' / 'a.md', path)
        self.assertNotIn('alias.md', self.listed(self.changes()))
        other = self.base / 'other'
        other.mkdir()
        (other / '.git').write_text(f'gitdir: {self.repo}/.git\n')
        with self.assertRaises(Refusal) as caught:
            changes(scan([str(other)]), str(other), self.states)
        self.assertEqual(caught.exception.code, 'git-not-repository')

    def test_a_subfolder_lists_and_commits_only_its_own_files(self):
        project = self.repo / 'docs'
        self.write('docs/a.md', '# A changed\n')
        self.write('AGENTS.md', '# Agents changed\n')
        result = self.changes(project)
        self.assertEqual(self.listed(result), {'docs/a.md': 'modified'})
        self.assertRefused('git-not-listed', lambda: self.commit([self.repo / 'AGENTS.md'], root=project))
        self.commit([project / 'a.md'], root=project)
        self.assertEqual(self.git('show', 'HEAD:docs/a.md'), '# A changed\n')
        self.assertEqual(self.git('show', 'HEAD:AGENTS.md'), '# Agents\n[A](docs/a.md)\n')
        self.assertIn(' M AGENTS.md', self.git('status', '--porcelain'))

    def test_a_nested_open_project_keeps_its_files(self):
        nested = self.repo / 'docs'
        self.write('docs/a.md', '# A changed\n')
        self.write('AGENTS.md', '# Agents changed\n')
        roots = [self.repo, nested]
        self.assertEqual(self.listed(self.changes(roots=roots)), {'AGENTS.md': 'modified'})
        self.assertEqual(self.listed(self.changes(nested, roots=roots)), {'docs/a.md': 'modified'})

    def test_protected_and_scope_excluded_folders_are_left_out(self):
        self.write('agent-architecture.json', '{"scope": {"version": 2, "exclude": ["archive"]}}\n')
        self.write('archive/old.md', '# Old\n')
        self.write('private/secret.md', '# Secret\n')
        self.write('docs/a.md', '# A changed\n')
        with patch.dict(os.environ, {ENVIRONMENT: str(self.repo / 'private')}):
            result = self.changes()
            self.assertEqual(self.listed(result), {'docs/a.md': 'modified'})
            self.assertRefused('git-not-listed', lambda: self.commit([self.repo / 'private' / 'secret.md']))

    def test_mounted_protected_and_state_folders_hide_edits_and_deletions_from_git(self):
        self.write('docs/a.md', '# Changed')
        (self.repo / 'docs/b.md').unlink()
        self.write('AGENTS.md', '# Allowed')
        protected = self.base / 'private'
        protected.mkdir()
        model = scan([str(self.repo)])
        root = str(self.repo)
        revision = changes(model, root, self.states)['revision']
        original = Path.lstat
        for folder in (protected, self.state):
            def mounted(path):
                return original(folder if path == self.repo / 'docs' else path)
            with self.subTest(folder=folder), patch.dict(os.environ, {ENVIRONMENT: str(protected)}), patch.object(Path, 'lstat', mounted):
                result = changes(model, root, self.states)
                self.assertEqual(self.listed(result), {'AGENTS.md': 'modified'})
                hidden = str(self.repo / 'docs/a.md')
                self.assertRefused('git-stale', lambda: git_changes.preview(model, root, self.states, revision, hidden))
                self.assertRefused('git-not-listed', lambda: commit(model, root, self.states, result['revision'], [hidden], 'Denied'))

    def test_staged_deletion_with_the_file_back_on_disk_is_partial(self):
        self.git('rm', '-q', '--cached', 'docs/a.md')
        self.assertEqual(self.listed(self.changes()), {'docs/a.md': 'modified'})
        self.assertRefused('git-partial', lambda: self.commit([self.repo / 'docs' / 'a.md']))


class CommitTests(Fixture, unittest.TestCase):
    def test_commits_the_chosen_files_and_preserves_everything_else(self):
        start = self.head()
        self.write('docs/a.md', '# A changed\n')
        (self.repo / 'docs' / 'b.md').unlink()
        self.write('docs/c.md', '# C\n')
        self.write('docs/keep.md', '# Keep staged\n')
        self.git('add', 'docs/keep.md')
        staged = self.git('ls-files', '-s', 'docs/keep.md')
        self.write('docs/keep.md', '# Keep staged\n')
        self.write('code.py', 'print(2)\n')
        self.git('add', 'code.py')
        result = self.commit([self.repo / 'docs' / 'a.md', self.repo / 'docs' / 'b.md'], message='\n \nDocs: update  \r\n\r\nBody\n\n')
        self.assertRegex(result['hash'], r'^[0-9a-f]{40}$')
        self.assertEqual(self.head(), result['hash'])
        self.assertEqual(self.git('rev-parse', 'HEAD^').strip(), start)
        self.assertEqual(self.git('log', '-1', '--format=%B'), 'Docs: update\n\nBody\n\n')
        self.assertEqual(self.git('show', 'HEAD:docs/a.md'), '# A changed\n')
        self.assertEqual(self.git('ls-tree', '--name-only', '-r', 'HEAD'),
                         '.gitignore\nAGENTS.md\ncode.py\ndocs/a.md\ndocs/keep.md\n')
        self.assertEqual(self.git('show', 'HEAD:docs/keep.md'), '# Keep\n')
        self.assertEqual(self.git('ls-files', '-s', 'docs/keep.md'), staged)
        self.assertEqual(self.git('diff', '--cached', '--name-only'), 'code.py\ndocs/keep.md\n')
        self.assertEqual(self.listed(self.changes()), {'docs/c.md': 'added', 'docs/keep.md': 'modified'})
        self.assertEqual(self.git('reflog', '-1', '--format=%gs'), 'commit: Docs: update\n')
        self.assertFalse((self.repo / '.git' / 'index.lock').exists())
        self.assertEqual([name for name in os.listdir(self.repo / '.git') if name.startswith('index.aae-')], [])

    def test_an_added_child_cannot_remove_a_parent_from_head(self):
        (self.repo / 'docs/a.md').unlink()
        child = self.write('docs/a.md/new.md', 'New')
        self.assertRefused('git-replacement', lambda: self.commit([child]))

    def test_an_added_file_cannot_remove_children_from_head_or_the_index(self):
        path = self.repo / 'docs/folder.md'
        child = self.write('docs/folder.md/keep.md', 'Keep this')
        self.git('add', '.')
        child.unlink()
        path.rmdir()
        path.write_text('New')
        self.assertRefused('git-replacement', lambda: self.commit([path]))
        self.git('commit', '-qm', 'Save staged child')
        self.git('rm', '--cached', 'docs/folder.md/keep.md')
        self.assertRefused('git-replacement', lambda: self.commit([path]))

    def test_last_commit_survives_reload_only_for_this_open_project_and_session(self):
        from workspace import Workspace
        project = Workspace(self.state)
        root = str(self.repo)
        project.open(root)
        project.enable_editing(root)
        self.write('docs/keep.md', 'Unrelated\n')
        self.git('add', 'docs/keep.md')
        saved = self.write('docs/a.md', 'Updated\n')
        deleted = self.repo / 'docs/b.md'
        deleted.unlink()
        paths = [str(saved), str(deleted)]
        review = project.git_changes(root)
        receipt = project.git_commit(root, review['revision'], paths, 'Review docs  \r\n\nBody\n')
        self.assertEqual(receipt, {'hash': self.head(), 'branch': 'main', 'message': 'Review docs\n\nBody',
                                   'files': [{'path': str(saved), 'status': 'modified'},
                                             {'path': str(deleted), 'status': 'deleted'}],
                                   'versions': {str(saved): hashlib.sha256(saved.read_bytes()).hexdigest(),
                                                str(deleted): None},
                                   'remaining': 1, 'remainingStaged': 'docs/keep.md'})
        self.assertRefused('git-stale', lambda: project.git_commit(root, review['revision'], paths, 'Stale'))
        self.assertEqual(project.snapshot()['gitReceipts'], {root: receipt})
        self.assertNotIn('gitReceipts', project.model)
        self.assertNotIn('Review docs', str(project.state))
        self.assertNotIn('gitReceipts', Workspace(self.state).snapshot())
        self.assertNotIn('gitReceipts', project.close(root))
        self.assertNotIn('gitReceipts', project.open(root))

    def test_deletion_of_a_tracked_file_without_an_editor_can_also_be_committed(self):
        from workspace import Workspace
        project = Workspace(self.state)
        path = self.repo / 'code.py'
        root = str(self.repo)
        self.assertEqual(project.open(root)['gitRoots'], [root])
        project.enable_editing(root)
        path.write_text('print(2)')
        self.assertEqual(project.git_changes(root)['files'], [])
        review = project.delete_preview(str(path))
        self.assertTrue(review['inLastCommit'])
        project.edit_delete(str(path), review['sha256'])
        changes = project.git_changes(root)
        self.assertEqual(self.listed(changes), {'code.py': 'deleted'})
        project.git_commit(root, changes['revision'], [str(path)], 'Remove old script')
        self.assertEqual(self.git('show', '--format=', '--name-status', 'HEAD').strip(), 'D\tcode.py')
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_deletion_preview_reports_the_committed_version_only_when_verifiable(self):
        from workspace import Workspace
        project = Workspace(self.state)
        path = self.write('docs/[abc].md', 'New')
        self.git('add', '--', str(path))
        root = str(path.parent)
        project.open(root)
        project.enable_editing(root)
        added = project.delete_preview(str(path))
        self.assertFalse(added['inLastCommit'])
        self.assertTrue(added['staged'])
        self.git('commit', '-qm', 'Add document')
        path.write_text('Edited')
        edited = project.delete_preview(str(path))
        self.assertTrue(edited['inLastCommit'])
        self.assertNotIn('staged', edited)
        self.git('add', '--', str(path))
        path.write_text('Another edit')
        self.assertTrue(project.delete_preview(str(path))['staged'])
        self.assertEqual(self.git('show', ':docs/[abc].md'), 'Edited')
        self.git('rm', '--cached', '-f', '--', str(path))
        self.assertNotIn('staged', project.delete_preview(str(path)))
        path.write_text('Edited')
        with patch.object(git_changes, '_repository', side_effect=Refusal('not-in-workspace')):
            self.assertNotIn('inLastCommit', project.delete_preview(str(path)))
        self.assertEqual(path.read_text(), 'Edited')

    def test_a_new_staged_document_deleted_from_disk_remains_reviewable(self):
        from workspace import Workspace
        project = Workspace(self.state)
        root = str(self.repo)
        path = self.write('docs/new.md', 'Keep staged')
        self.git('add', 'docs/new.md')
        project.open(root)
        project.enable_editing(root)
        review = project.delete_preview(str(path))
        self.assertTrue(review['staged'])
        project.edit_delete(str(path), review['sha256'])
        changes = project.git_changes(root)
        self.assertEqual(changes['files'], [{'path': str(path), 'status': 'added', 'staged': True, 'partial': True}])
        self.assertEqual(git_changes.preview(scan([root]), root, self.states, changes['revision'], str(path)),
                         {'before': '', 'staged': 'Keep staged', 'after': ''})
        self.assertRefused('git-partial', lambda: self.commit([path]))
        self.commit([self.write('docs/a.md', 'Unrelated edit')])
        self.assertEqual(self.git('show', ':docs/new.md'), 'Keep staged')
        self.assertEqual(self.git('ls-tree', 'HEAD', 'docs/new.md'), '')
        self.assertFalse(path.exists())

    def test_a_repository_without_commits(self):
        fresh = self.base / 'fresh'
        fresh.mkdir()
        self.git('init', '-q', cwd=fresh)
        self.write('AGENTS.md', '# Fresh\n', root=fresh)
        self.write('docs/one.md', '# One\n', root=fresh)
        self.write('docs/staged.md', '# Staged\n', root=fresh)
        self.git('add', 'docs/staged.md', cwd=fresh)
        result = changes(scan([str(fresh)]), str(fresh), self.states)
        self.assertEqual(result['branch'], 'main')
        self.assertEqual({Path(item['path']).relative_to(fresh).as_posix(): item['status'] for item in result['files']},
                         {'AGENTS.md': 'added', 'docs/one.md': 'added', 'docs/staged.md': 'added'})
        made = self.commit([fresh / 'AGENTS.md'], message='First', root=fresh)['hash']
        self.assertEqual(self.head(fresh), made)
        self.assertEqual(self.git('rev-list', '--count', 'HEAD', cwd=fresh).strip(), '1')
        self.assertEqual(self.git('ls-tree', '--name-only', '-r', 'HEAD', cwd=fresh), 'AGENTS.md\n')
        self.assertEqual(self.git('diff', '--cached', '--name-only', cwd=fresh), 'docs/staged.md\n')
        self.assertEqual(self.git('reflog', '-1', '--format=%gs', cwd=fresh), 'commit (initial): First\n')

    def test_a_linked_worktree_commits_on_its_own_branch(self):
        tree = self.base / 'tree'
        self.git('worktree', 'add', '-q', str(tree), '-b', 'feature')
        main_index = (self.repo / '.git' / 'index').read_bytes()
        start = self.head()
        self.write('docs/a.md', '# Feature\n', root=tree)
        result = changes(scan([str(tree)]), str(tree), self.states)
        self.assertEqual(result['branch'], 'feature')
        made = self.commit([tree / 'docs' / 'a.md'], root=tree)['hash']
        self.assertEqual(self.git('rev-parse', 'feature').strip(), made)
        self.assertEqual(self.git('rev-parse', 'main').strip(), start)
        self.assertEqual((self.repo / '.git' / 'index').read_bytes(), main_index)
        self.assertEqual(self.git('status', '--porcelain', cwd=tree), '')

    def test_a_stale_revision_is_refused(self):
        self.write('docs/a.md', '# A changed\n')
        revision = self.changes()['revision']
        target = [self.repo / 'docs' / 'a.md']
        self.write('docs/a.md', '# A changed again\n')
        self.assertRefused('git-stale', lambda: self.commit(target, revision=revision))
        revision = self.changes()['revision']
        self.git('add', 'docs/a.md')
        self.assertRefused('git-stale', lambda: self.commit(target, revision=revision))
        revision = self.changes()['revision']
        self.write('code.py', 'print(3)\n')
        self.git('commit', '-q', '-am', 'Elsewhere')
        self.assertRefused('git-stale', lambda: self.commit(target, revision=revision))
        self.assertRefused('git-stale', lambda: self.commit(target, revision='not a revision'))

    def test_a_file_recreated_or_made_executable_during_commit_requires_another_review(self):
        path = self.repo / 'docs' / 'a.md'
        before = self.head()
        index = self.repo / '.git' / 'index'
        staged = index.read_bytes()
        path.unlink()
        for change in (lambda: path.write_text('Restored'), lambda: path.chmod(0o755)):
            with patch('git_changes._check_replacements', side_effect=lambda *_: change()):
                with self.assertRaises(Refusal) as caught:
                    self.commit([path])
            self.assertEqual(caught.exception.code, 'git-stale')
            self.assertEqual(path.read_text(), 'Restored')
            self.assertEqual(self.head(), before)
            self.assertEqual(index.read_bytes(), staged)
            self.assertFalse(index.with_name('index.lock').exists())

    def test_invalid_messages_and_selections(self):
        self.write('docs/a.md', '# A changed\n')
        target = [self.repo / 'docs' / 'a.md']
        for message in ('', '  \n\t\n', 'a\x00b', None):
            with self.subTest(message=message):
                self.assertRefused('git-message', lambda: self.commit(target, message=message))
        self.assertRefused('git-message', lambda: self.commit(target, message='x' * (64 * 1024 + 1)))
        self.assertRefused('git-selection', lambda: self.commit([]))
        self.assertRefused('git-selection', lambda: self.commit(['docs/a.md']))
        self.assertRefused('git-selection', lambda: self.commit([str(self.repo) + '/docs/../docs/a.md']))
        for path in (self.repo / 'docs' / 'keep.md', self.repo / 'code.py', self.base / 'outside.md',
                     self.repo / '.git' / 'config', self.repo / 'ignored.md'):
            with self.subTest(path=path):
                self.assertRefused('git-not-listed', lambda: self.commit([path]))

    def test_partial_staging_is_refused(self):
        self.write('docs/a.md', '# A staged\n')
        self.git('add', 'docs/a.md')
        self.write('docs/a.md', '# A on disk\n')
        self.assertEqual(self.listed(self.changes()), {'docs/a.md': 'modified'})
        self.assertRefused('git-partial', lambda: self.commit([self.repo / 'docs' / 'a.md']))

    def test_a_fully_staged_file_and_an_intent_to_add_are_committed(self):
        self.write('docs/a.md', '# A staged\n')
        self.git('add', 'docs/a.md')
        self.write('docs/new.md', '# New\n')
        self.git('add', '-N', 'docs/new.md')
        self.assertEqual(self.listed(self.changes()), {'docs/a.md': 'modified', 'docs/new.md': 'added'})
        self.commit([self.repo / 'docs' / 'a.md', self.repo / 'docs' / 'new.md'])
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_a_merge_in_progress_and_conflicts_are_refused(self):
        self.git('checkout', '-q', '-b', 'other')
        self.write('docs/a.md', '# Other\n')
        self.git('commit', '-q', '-am', 'Other')
        self.git('checkout', '-q', 'main')
        self.write('docs/a.md', '# Main\n')
        self.git('commit', '-q', '-am', 'Main')
        self.git('merge', '-q', 'other', check=False)
        self.write('docs/keep.md', '# Keep changed\n')
        self.assertRefused('git-operation', lambda: self.commit([self.repo / 'docs' / 'keep.md']))

    def test_a_detached_head_is_refused(self):
        self.git('checkout', '-q', '--detach')
        self.write('docs/a.md', '# A changed\n')
        self.assertEqual(self.changes()['branch'], '')
        self.assertRefused('git-detached', lambda: self.commit([self.repo / 'docs' / 'a.md']))

    def test_a_held_index_lock_is_respected(self):
        self.write('docs/a.md', '# A changed\n')
        revision = self.changes()['revision']
        lock = self.repo / '.git' / 'index.lock'
        lock.write_bytes(b'someone else')
        with self.assertRaises(Refusal) as caught:
            self.commit([self.repo / 'docs' / 'a.md'], revision=revision)
        self.assertEqual(caught.exception.code, 'git-busy')
        self.assertEqual(lock.read_bytes(), b'someone else')
        lock.unlink()
        self.assertEqual(self.git('rev-list', '--count', 'HEAD').strip(), '1')

    def test_a_missing_author_is_refused_before_anything_is_written(self):
        (self.home / '.gitconfig').write_text('[init]\n\tdefaultBranch = main\n')
        self.write('docs/a.md', '# A changed\n')
        objects = sorted(path for path in (self.repo / '.git' / 'objects').rglob('*'))
        self.assertRefused('git-identity', lambda: self.commit([self.repo / 'docs' / 'a.md']))
        self.assertEqual(sorted(path for path in (self.repo / '.git' / 'objects').rglob('*')), objects)

    def test_a_commit_whose_staging_area_cannot_be_updated_says_so(self):
        self.write('docs/a.md', '# A changed\n')
        start = self.head()
        with patch('git_changes._update_index', side_effect=OSError(5, 'Input/output error')):
            with self.assertRaises(Refusal) as caught:
                self.commit([self.repo / 'docs' / 'a.md'])
        self.assertEqual(caught.exception.code, 'git-index')
        made = self.head()
        self.assertNotEqual(made, start)
        self.assertIn(made, str(caught.exception))
        self.assertFalse((self.repo / '.git' / 'index.lock').exists())

    def test_checkout_at_the_same_commit_before_locking_needs_another_review(self):
        self.git('branch', 'another')
        path = self.write('docs/a.md', '# A changed\n')
        self.write('docs/keep.md', '# Already staged\n')
        self.git('add', 'docs/keep.md')
        original = self.head()
        lock = git_changes._lock

        def switch_then_lock(repo):
            self.git('checkout', '-q', 'another')
            return lock(repo)

        with patch('git_changes._lock', side_effect=switch_then_lock):
            with self.assertRaises(Refusal) as caught:
                self.commit([path])
        self.assertEqual(caught.exception.code, 'git-stale')
        self.assertEqual(self.git('symbolic-ref', '--short', 'HEAD').strip(), 'another')
        for branch in ('main', 'another'):
            self.assertEqual(self.git('rev-parse', branch).strip(), original)
        self.assertEqual(self.git('diff', '--cached', '--name-only'), 'docs/keep.md\n')
        self.assertEqual(self.git('diff', '--name-only'), 'docs/a.md\n')
        self.assertFalse((self.repo / '.git' / 'index.lock').exists())

    def test_a_branch_moved_by_another_program_during_the_commit_is_stale(self):
        self.write('docs/a.md', '# A changed\n')
        real = git_changes._tree
        def tree_then_move(repo, lines):
            built = real(repo, lines)
            self.write('code.py', 'print(9)\n')
            self.git('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'Racing', '--only', 'code.py')
            return built
        with patch('git_changes._tree', side_effect=tree_then_move), \
                patch('git_changes._lock', return_value=(str(self.base / 'no.lock'), None)):
            with self.assertRaises(Refusal) as caught:
                self.commit([self.repo / 'docs' / 'a.md'])
        self.assertEqual(caught.exception.code, 'git-stale', str(caught.exception))
        self.assertEqual(self.git('log', '-1', '--format=%s'), 'Racing\n')

    def test_a_git_that_hangs_is_stopped(self):
        self.write('docs/a.md', '# A changed\n')
        with patch('git_changes.subprocess.run', side_effect=subprocess.TimeoutExpired('git', 1)):
            with self.assertRaises(Refusal) as caught:
                self.changes()
        self.assertEqual(caught.exception.code, 'git-timeout')


class ProjectProgramTests(Fixture, unittest.TestCase):
    """The repository configuration is project data: none of the programs it names may run."""

    def install_spies(self):
        markers = []
        hooks = self.repo / '.git' / 'hooks'
        for event in ('pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'reference-transaction',
                      'post-index-change', 'pre-auto-gc'):
            script, marker = self.spy(f'hook-{event}')
            shutil.copy(script, hooks / event)
            markers.append(marker)
        other = self.base / 'other-hooks'
        other.mkdir()
        script, marker = self.spy('hooks-path')
        for event in ('pre-commit', 'reference-transaction', 'post-index-change'):
            shutil.copy(script, other / event)
        markers.append(marker)
        script, marker = self.spy('configured-hook')
        self.git('config', 'hook.spy.command', str(script))
        for event in ('pre-commit', 'reference-transaction', 'post-index-change', 'post-commit'):
            self.git('config', '--add', 'hook.spy.event', event)
        markers.append(marker)
        script, marker = self.spy('filter')
        self.git('config', 'filter.spy.clean', str(script))
        self.git('config', 'filter.spy.smudge', str(script))
        self.git('config', 'filter.spy.required', 'true')
        markers.append(marker)
        script, marker = self.spy('process-filter')
        self.git('config', 'filter.lfsish.process', str(script))
        markers.append(marker)
        script, marker = self.spy('fsmonitor')
        self.git('config', 'core.fsmonitor', str(script))
        markers.append(marker)
        script, marker = self.spy('gpg')
        self.git('config', 'gpg.program', str(script))
        self.git('config', 'commit.gpgSign', 'true')
        markers.append(marker)
        script, marker = self.spy('pager')
        self.git('config', 'core.pager', str(script))
        markers.append(marker)
        self.write('.gitattributes', 'filtered.md filter=spy\nprocessed.md filter=lfsish\n')
        self.git('-c', 'core.hooksPath=/dev/null', 'add', '.gitattributes')
        self.git('-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', '-c', 'core.fsmonitor=false',
                 '-c', 'hook.spy.enabled=false', 'commit', '-q', '-m', 'Attributes')
        self.git('config', 'core.hooksPath', str(other))
        return markers

    def test_hooks_filters_fsmonitor_signing_and_pager_never_run(self):
        markers = self.install_spies()
        for marker in self.markers.iterdir():
            marker.unlink()
        self.write('filtered.md', '# Filtered\n')
        self.write('processed.md', '# Processed\n')
        self.write('docs/a.md', '# A changed\n')
        labels = git_changes.status(scan([str(self.repo)]), str(self.repo), self.states)
        result = self.changes()
        self.assertEqual(labels['files'], result['files'])
        self.assertEqual(self.listed(result), {'docs/a.md': 'modified'})
        made = self.commit([self.repo / 'docs' / 'a.md'])['hash']
        self.assertEqual(sorted(self.markers.iterdir()), [])
        self.assertNotIn('gpgsig', self.git('-c', 'core.fsmonitor=false', 'cat-file', 'commit', made))
        self.assertRefused('git-not-listed', lambda: self.commit([self.repo / 'filtered.md']))
        environment = dict(os.environ, GIT_CONFIG_NOSYSTEM='1')
        subprocess.run([GIT, 'add', 'filtered.md'], cwd=self.repo, env=environment, capture_output=True,
                       stdin=subprocess.DEVNULL, check=False)
        self.assertTrue(any(marker.exists() for marker in markers), 'the spies do not fire in Git itself')

    def test_a_bare_repository_planted_in_the_project_is_not_used(self):
        project = self.base / 'planted'
        project.mkdir()
        self.git('init', '-q', '--bare', str(project))
        script, marker = self.spy('planted')
        self.git('config', 'core.fsmonitor', str(script), cwd=project)
        (project / 'AGENTS.md').write_text('# Planted\n')
        with self.assertRaises(Refusal) as caught:
            changes(scan([str(project)]), str(project), self.states)
        self.assertIn(caught.exception.code, {'git-not-repository', 'git-failed'})
        self.assertFalse(marker.exists())


if __name__ == '__main__':
    unittest.main()
