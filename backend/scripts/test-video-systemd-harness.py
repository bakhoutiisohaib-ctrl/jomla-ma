"""Windows/Linux portable harness control-flow regression tests; no live systemd operations."""
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('systemd_lab', Path(__file__).with_name('verify-video-systemd-lab.py'))
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)

class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base/'opt'
        self.unit = self.base/'unit'
        self.runtime = self.base/'runtime'
        self.drop = self.base/'drop'/'probe.conf'
        self.group = self.base/'cgroup'
        for directory in (self.root,self.runtime,self.drop.parent,self.group):
            directory.mkdir()
        self.unit.write_text('synthetic')
        self.drop.write_text('synthetic')
        self.events = self.group/'cgroup.events'
        self.events.write_text('populated 0\nfrozen 0\n')
        paths = patch.multiple(lab, ROOT=self.root, UNIT=self.unit, RUNTIME=self.runtime, DROP=self.drop, CGROUP=self.group)
        paths.start()
        self.addCleanup(paths.stop)

    def test_cleanup_stops_and_removes_owned_paths(self):
        with patch.object(lab,'systemctl') as ctl, patch.object(lab,'wait_stopped'), patch.object(lab,'wait_no_native'):
            lab.cleanup_lab()
        self.assertEqual(ctl.call_args_list[0].args, ('stop', lab.NAME))
        self.assertEqual(ctl.call_args_list[-1].args, ('daemon-reload',))
        self.assertFalse(any(p.exists() for p in (self.root,self.unit,self.runtime,self.drop.parent)))

    def test_populated_group_preserves_paths(self):
        self.events.write_text('populated 1\n')
        with patch.object(lab,'systemctl'), patch.object(lab,'wait_stopped'), patch.object(lab,'wait_no_native'):
            with self.assertRaisesRegex(RuntimeError,'still populated'):
                lab.cleanup_lab()
        self.assertTrue(all(p.exists() for p in (self.root,self.unit,self.runtime,self.drop)))

    def test_stop_failure_preserves_paths(self):
        with patch.object(lab,'systemctl',side_effect=RuntimeError('stop failed')):
            with self.assertRaisesRegex(RuntimeError,'stop failed'):
                lab.cleanup_lab()
        self.assertTrue(all(p.exists() for p in (self.root,self.unit,self.runtime,self.drop)))

    def test_native_survivor_preserves_paths(self):
        with patch.object(lab,'systemctl'), patch.object(lab,'wait_stopped'), patch.object(lab,'wait_no_native',side_effect=RuntimeError('survivor')):
            with self.assertRaisesRegex(RuntimeError,'survivor'):
                lab.cleanup_lab()
        self.assertTrue(all(p.exists() for p in (self.root,self.unit,self.runtime,self.drop)))

    def test_no_pass_before_cleanup(self):
        output=self.base/'result.json'
        with self.assertRaisesRegex(RuntimeError,'verified cleanup'):
            lab.publish_summary(output, {'status':'PASS'})
        self.assertFalse(output.exists())

    def test_verified_summary_and_no_overwrite(self):
        output=self.base/'result.json'
        summary={'status':'PASS','cleanupVerified':True}
        with contextlib.redirect_stdout(io.StringIO()):
            lab.publish_summary(output,summary)
            with self.assertRaises(FileExistsError):
                lab.publish_summary(output,summary)
        self.assertEqual(json.loads(output.read_text()),summary)

    def test_preexisting_lab_refused_without_mutation(self):
        with self.assertRaisesRegex(RuntimeError,'overwrite'):
            lab.stage()
        self.assertTrue(all(p.exists() for p in (self.root,self.unit,self.runtime,self.drop)))

    def test_readonly_cgroup_mount_rejected_even_if_access_says_writable(self):
        with patch.object(lab.os,'statvfs',return_value=SimpleNamespace(f_flag=1),create=True), \
             patch.object(lab.os,'access',return_value=True):
            self.assertFalse(lab.cgroup_mount_writable())

    def test_cgroup_mount_requires_both_writable_mount_and_permission(self):
        with patch.object(lab.os,'statvfs',return_value=SimpleNamespace(f_flag=0),create=True), \
             patch.object(lab.os,'access',return_value=True):
            self.assertTrue(lab.cgroup_mount_writable())
        with patch.object(lab.os,'statvfs',return_value=SimpleNamespace(f_flag=0),create=True), \
             patch.object(lab.os,'access',return_value=False):
            self.assertFalse(lab.cgroup_mount_writable())

    def test_fresh_unit_starts_without_reset(self):
        with patch.object(lab,'systemctl',side_effect=['loaded',str(self.unit),'inactive','']) as ctl:
            lab.start_unit()
        self.assertEqual(ctl.call_args_list[-1].args,('start',lab.NAME))
        self.assertFalse(any(c.args[0]=='reset-failed' for c in ctl.call_args_list))

    def test_failed_unit_is_reset_before_start(self):
        with patch.object(lab,'systemctl',side_effect=['loaded',str(self.unit),'failed','','']) as ctl:
            lab.start_unit()
        self.assertEqual([c.args for c in ctl.call_args_list[-2:]],[('reset-failed',lab.NAME),('start',lab.NAME)])

    def test_wrong_unit_fragment_is_rejected(self):
        with patch.object(lab,'systemctl',side_effect=['loaded','/unexpected/unit']) as ctl:
            with self.assertRaisesRegex(RuntimeError,'unexpected lab unit fragment'):
                lab.start_unit()
        self.assertEqual(ctl.call_count,2)

    def test_start_failure_propagates(self):
        with patch.object(lab,'systemctl',side_effect=['loaded',str(self.unit),'inactive',RuntimeError('start failed')]):
            with self.assertRaisesRegex(RuntimeError,'start failed'):
                lab.start_unit()

    def test_unloaded_definition_rejected(self):
        with patch.object(lab,'systemctl',return_value='not-found') as ctl:
            with self.assertRaisesRegex(RuntimeError,'not loaded'):
                lab.start_unit()
        self.assertEqual(ctl.call_count,1)

    def test_running_unit_is_not_restarted(self):
        with patch.object(lab,'systemctl',side_effect=['loaded',str(self.unit),'active']) as ctl:
            with self.assertRaisesRegex(RuntimeError,'unexpected lab unit state'):
                lab.start_unit()
        self.assertEqual(ctl.call_count,3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
