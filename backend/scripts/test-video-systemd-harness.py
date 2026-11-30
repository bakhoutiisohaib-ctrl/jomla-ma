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
probe_spec = importlib.util.spec_from_file_location('resource_probe', Path(__file__).with_name('systemd-resource-probe.py'))
probe = importlib.util.module_from_spec(probe_spec)
probe_spec.loader.exec_module(probe)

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

    def test_supervisor_security_rejects_missing_capability_or_protection(self):
        fields = {'Uid':'0 0 0 0','CapEff':'400e1','CapPrm':'400e1','CapBnd':'400e1','NoNewPrivs':'1','Seccomp':'2'}
        cases = [(None,None),('Uid','61001 61001 61001 61001'),('CapEff','40061'),('CapPrm','40061'),('CapBnd','ffffffff'),('NoNewPrivs','0'),('Seccomp','0')]
        for key,value in cases:
            with self.subTest(field=key):
                status = dict(fields)
                if key: status[key] = value
                text = ''.join(k+': '+v+'\n' for k,v in status.items())
                with patch.object(lab,'systemctl',return_value='999'), patch.object(lab,'Path',return_value=SimpleNamespace(read_text=lambda:text)):
                    if key:
                        with self.assertRaises(RuntimeError): lab.supervisor_security()
                    else:
                        self.assertEqual(lab.supervisor_security()['CapEff'],'400e1')

    def test_cleanup_clears_owned_failed_state(self):
        self.events.write_text('populated 0\n')
        with patch.object(lab,'systemctl') as ctl, patch.object(lab,'wait_stopped'), patch.object(lab,'wait_no_native'), patch.object(lab,'active_state',return_value='failed'):
            lab.cleanup_lab()
        ctl.assert_any_call('reset-failed',lab.NAME)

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

    def test_absent_systemd_unit_confirmed(self):
        with patch.object(lab,'run',return_value=SimpleNamespace(returncode=1,stdout='LoadState=not-found\nActiveState=inactive\nFragmentPath=\n')) as command:
            lab.require_unused_unit()
        self.assertIn('--all',command.call_args.args[0])

    def test_existing_or_unconfirmed_unit_refused(self):
        for result in (SimpleNamespace(returncode=0,stdout='LoadState=loaded\nActiveState=inactive\nFragmentPath=/etc/systemd/system/jomla-video-lab.service\n'), SimpleNamespace(returncode=0,stdout='LoadState=masked\nActiveState=inactive\nFragmentPath=/dev/null\n'), SimpleNamespace(returncode=1,stdout=''), SimpleNamespace(returncode=2,stdout='LoadState=not-found\nActiveState=inactive\nFragmentPath=\n')):
            with patch.object(lab,'run',return_value=result):
                with self.assertRaisesRegex(RuntimeError,'shadow'):
                    lab.require_unused_unit()

    def test_pid_marker_written_and_stale_marker_refused(self):
        with patch.object(probe,'RUNTIME',self.runtime):
            probe.publish_pid('memory-child.pid',1234)
            self.assertEqual((self.runtime/'memory-child.pid').read_text(),'1234')
            self.assertFalse((self.runtime/'memory-child.pid.tmp').exists())
            with self.assertRaisesRegex(RuntimeError,'stale'):
                probe.publish_pid('memory-child.pid',5678)
            self.assertEqual((self.runtime/'memory-child.pid').read_text(),'1234')

    def test_cpu_success_does_not_signal_reaped_pids(self):
        before={'usage_usec':'0','nr_throttled':'0'}
        after={'usage_usec':'4000000','nr_throttled':'10'}
        with patch.object(probe,'values',side_effect=[before,after]), patch.object(probe.os,'fork',side_effect=[11,12,13,14],create=True), patch.object(probe.os,'waitpid',return_value=(14,0)) as wait, patch.object(probe.os,'kill') as kill, patch.object(probe.time,'monotonic',side_effect=[0,4]), patch.object(probe,'GROUP',self.group):
            (self.group/'cpu.max').write_text('100000 100000')
            with contextlib.redirect_stdout(io.StringIO()): probe.cpu()
        self.assertEqual(wait.call_count,4)
        kill.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
