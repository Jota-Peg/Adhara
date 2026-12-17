import fcntl
import os
import unittest
from unittest.mock import patch

from tests.test_editing import Fixture, Workspace, sha
import editing


class DeleteTests(Fixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.other = self.root / 'notes.txt'
        self.other.write_text('Draft')
        self.work = Workspace(self.state)
        self.work.open(str(self.root))
        self.work.enable_editing(str(self.root))
        self.path = str(self.doc)
        self.version = sha(self.doc.read_bytes())

    def delete(self):
        return self.work.edit_delete(self.path, self.version)

    def test_only_the_file_disappears_and_the_missing_reference_is_visible_immediately(self):
        self.work.note(self.path, 'Remember this path')
        self.assertEqual(self.work.delete_preview(self.path)['sha256'], self.version)
        after = self.delete()
        self.assertFalse(self.doc.exists())
        self.assertTrue(self.doc.parent.exists())
        self.assertEqual(after['notes'][self.path], 'Remember this path')
        self.assertTrue(after['deletion']['durable'])
        self.assertTrue(any(n['path'] == self.path and n['status'] == 'missing' for n in after['nodes']))
        self.assertTrue(any(n['path'] == self.path and n['status'] == 'missing' for n in self.work.model['nodes']))
        self.assertRefused('not-in-workspace', self.delete)

    def test_regular_inventoried_file_without_a_scan_hash(self):
        path = str(self.other)
        self.assertRefused('not-editable-type', lambda: self.work.edit_read(path))
        preview = self.work.delete_preview(path)
        self.assertEqual(preview, {'sha256': sha(b'Draft'), 'bytes': 5})
        self.work.edit_delete(path, preview['sha256'])
        self.assertFalse(self.other.exists())

    def test_only_current_documents_with_the_correct_permission(self):
        self.assertRefused('conflict', lambda: self.work.edit_delete(self.path, None))
        self.assertRefused('not-in-workspace', lambda: self.work.edit_delete(str(self.doc.parent), self.version))
        self.assertRefused('not-in-workspace', lambda: self.work.delete_preview(str(self.base / 'outside.md')))
        self.assertRefused('protected', self.delete, self.protect(self.doc))
        self.work.open(str(self.doc.parent))
        self.assertRefused('edit-not-granted', self.delete)
        self.work.enable_editing(str(self.doc.parent))
        self.work.disable_editing(str(self.doc.parent))
        self.assertRefused('edit-not-granted', lambda: self.work.delete_preview(self.path))

    def test_rejects_late_changes_links_and_read_only_files(self):
        self.doc.write_text('# New')
        self.assertRefused('conflict', self.delete)
        self.version = sha(self.doc.read_bytes())
        self.doc.chmod(0o444)
        self.assertRefused('read-only-file', self.delete)
        self.doc.chmod(0o644)
        os.link(self.doc, self.base / 'alias')
        self.assertRefused('hardlink', self.delete)
        self.doc.unlink()
        self.doc.symlink_to(self.base / 'alias')
        self.assertRefused('not-regular', self.delete)
        self.doc.unlink()
        self.assertRefused('missing', self.delete)

    def single_use(self):
        return self.work.delete_preview(self.path, str(self.root))['permit']

    def test_one_time_deletion_does_not_allow_any_other_write_or_persist(self):
        self.work.disable_editing(str(self.root))
        before = self.work.state_file.read_bytes()
        permit = self.single_use()
        self.assertEqual(self.work.state_file.read_bytes(), before)
        self.assertRefused('edit-not-granted', self.delete)
        self.assertRefused('edit-not-granted', lambda: self.work.edit_read(self.path))
        self.assertRefused('edit-not-granted', lambda: self.work.edit_save(self.path, self.version, 'other'))
        result = self.work.edit_delete(self.path, self.version, permit)
        self.assertFalse(self.doc.exists())
        self.assertEqual(result['editing'], {})
        self.assertNotIn('editing', self.work.state)
        self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(self.path, self.version, permit))

    def test_review_does_not_transfer_to_a_different_file_or_version_or_fall_back_to_editing(self):
        self.other.write_bytes(self.doc.read_bytes())
        for path, version in [(str(self.other), self.version), (self.path, sha(b'different'))]:
            permit = self.single_use()
            self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(path, version, permit))
            self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(self.path, self.version, permit))
        for invalid in ['', False, [], {}]:
            self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(self.path, self.version, invalid))
        self.assertTrue(self.doc.is_file())
        self.assertTrue(self.other.is_file())
        self.assertRefused('not-in-workspace', lambda: self.work.delete_preview(self.path, []))
        self.work.open(str(self.doc.parent))
        self.assertRefused('edit-not-granted', self.single_use)

    def test_one_time_review_still_checks_on_disk_and_is_spent_on_conflict(self):
        self.work.disable_editing(str(self.root))
        permit = self.single_use()
        old = self.doc.read_bytes()
        self.doc.write_text('Changed')
        self.assertRefused('conflict', lambda: self.work.edit_delete(self.path, self.version, permit))
        self.doc.write_bytes(old)
        self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(self.path, self.version, permit))

    def test_cancel_disable_rescan_timeout_and_eviction_invalidate_the_review(self):
        self.work.disable_editing(str(self.root))

        def refused(token):
            self.assertRefused('edit-not-granted', lambda: self.work.edit_delete(self.path, self.version, token))

        permit = self.single_use()
        self.work.cancel_delete(permit)
        refused(permit)
        permit = self.single_use()
        self.work.refresh()
        refused(permit)
        permit = self.single_use()
        self.work.disable_editing(str(self.root))
        refused(permit)
        with patch('workspace.time.monotonic', return_value=1):
            permit = self.single_use()
        with patch('workspace.time.monotonic', return_value=601):
            refused(permit)
        with patch('workspace.DELETE_REVIEW_LIMIT', 1):
            permit = self.single_use()
            latest = self.single_use()
            refused(permit)
            self.work.enable_editing(str(self.root))
            self.work.cancel_delete(latest)
            refused(latest)
            self.delete()
            self.assertFalse(self.doc.exists())

    def test_another_writer_holds_the_folder(self):
        fd = os.open(self.doc.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertRefused('write-failed', self.delete)
        finally:
            os.close(fd)
        self.delete()
        self.assertFalse(self.doc.exists())

    def test_a_redirected_parent_does_not_remove_either_copy(self):
        original = self.doc.read_bytes()
        moved = self.root / 'previous'
        elsewhere = self.base / 'elsewhere'
        elsewhere.mkdir()
        other = elsewhere / self.doc.name
        other.write_bytes(original)
        lock = editing._lock

        def move_before_lock(fd):
            self.doc.parent.rename(moved)
            self.doc.parent.symlink_to(elsewhere, target_is_directory=True)
            lock(fd)

        with patch('editing._lock', side_effect=move_before_lock), self.assertRaises(editing.Refusal) as caught:
            self.delete()
        self.assertEqual(caught.exception.code, 'folder-changed')
        self.assertEqual((moved / self.doc.name).read_bytes(), original)
        self.assertEqual(other.read_bytes(), original)

    def test_ambiguous_unlink_and_failed_refresh_are_not_reported_as_a_safe_retry(self):
        unlink = os.unlink
        def uncertain(*args, **kwargs):
            unlink(*args, **kwargs)
            raise OSError()
        with patch('editing.os.unlink', side_effect=uncertain), self.assertRaises(editing.Refusal) as caught:
            self.delete()
        self.assertEqual(caught.exception.code, 'unconfirmed')
        self.assertFalse(self.doc.exists())
        self.doc.write_text('Recreated')
        self.version = sha(self.doc.read_bytes())
        with patch.object(self.work, 'refresh', side_effect=OSError()), self.assertRaises(editing.Refusal) as caught:
            self.delete()
        self.assertEqual(caught.exception.code, 'deleted-scan-failed')
        self.assertFalse(self.doc.exists())
