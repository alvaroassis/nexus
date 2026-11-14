"""Protect the boundary between network discovery, pairing, and device controls."""
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'image/runtime'))
import nexus_backend as backend
import nexus_devices as devices
import nexus_discovery as discovery


class EnrollmentTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        for mocker in (patch.object(backend, 'STATE', pathlib.Path(self.directory.name)),
                       patch.object(backend, 'authenticated', return_value={'cookie': 'session'}),
                       patch.object(backend, 'access', return_value='fixture')):
            mocker.start()
            self.addCleanup(mocker.stop)
        self.state = {'cookie': 'session'}
        discovery.PAIRS.clear()
        self.entries = [{'entry_id': 'cast', 'domain': 'cast', 'state': 'loaded'}]
        self.entities = [self.entity('tv1', 'cast', 'one'), self.entity('tv2', 'cast', 'two')]
        self.states = [self.tv('tv1'), self.tv('tv2')]
        self.flows = [{'flow_id': 'lg', 'handler': 'webostv', 'context': {'source': 'ssdp'}}]
        self.sent = []
        mocker = patch.object(backend, 'ws', side_effect=self.ws)
        mocker.start()
        self.addCleanup(mocker.stop)

    @staticmethod
    def entity(name, entry, device):
        return {'id': name, 'entity_id': 'media_player.' + name, 'config_entry_id': entry, 'device_id': device}

    @staticmethod
    def tv(name):
        return {'entity_id': 'media_player.' + name, 'state': 'on',
                'attributes': {'friendly_name': name, 'supported_features': 256}}

    def ws(self, state, commands):
        self.sent.extend(commands)
        values = {'auth/current_user': {'is_admin': True}, 'get_config': {'components': ['ssdp', 'zeroconf']},
                  'get_states': self.states, 'config/entity_registry/list': self.entities,
                  'config/device_registry/list': [], 'config/area_registry/list': [],
                  'config_entries/get': self.entries, 'frontend/get_user_data': {'value': {}},
                  'config_entries/flow/progress': self.flows}
        return [values.get(command['type'], {}) for command in commands]

    def call(self, action, data):
        return discovery.perform(backend, self.state, action, data)

    def test_automatic_core_devices_are_absent_and_cannot_receive_commands(self):
        snapshot, _ = backend.perform('snapshot', {}, 'cookie')
        self.assertEqual(snapshot['states'], [])
        self.assertEqual(snapshot['entities'], [])
        with self.assertRaises(backend.Failure) as error:
            backend.perform('control', {'entity_id': 'media_player.tv1', 'service': 'turn_off'}, 'cookie')
        self.assertEqual(error.exception.code, 'deviceNotAdded')
        self.assertFalse(any(c['type'] == 'call_service' for c in self.sent))

    def test_discovery_lists_candidates_but_does_not_enroll_or_start_pairing(self):
        with patch.object(backend, 'request', return_value=['cast', 'webostv']) as request:
            result = self.call('discover', {})
        self.assertEqual(len(result['found']), 3)
        self.assertEqual(result['configured'], [])
        request.assert_called_once_with('/api/config/config_entries/flow_handlers?type=integration', token='fixture')
        self.assertFalse(devices.approvals(backend))

    def test_confirmation_is_required_and_scoped_to_one_device_and_protocol(self):
        choice = devices.key(self.entities[0])
        step = self.call('pair', {'candidate_id': choice})
        self.assertEqual(step['phase'], 'confirm')
        self.assertFalse(devices.approvals(backend))
        with self.assertRaises(backend.Failure):
            self.call('pair-step', {'flow_id': step['flow_id'], 'values': {'selection': devices.key(self.entities[1])}})
        result = self.call('pair-step', {'flow_id': step['flow_id'], 'values': {'selection': choice}})
        self.assertEqual(result['type'], 'create_entry')
        self.entities.append(self.entity('lg', 'webos', 'one'))
        self.states.append(self.tv('lg'))
        snapshot, _ = backend.perform('snapshot', {}, 'cookie')
        self.assertEqual([s['entity_id'] for s in snapshot['states']], ['media_player.tv1'])
        backend.perform('control', {'entity_id': 'media_player.tv1', 'service': 'turn_off'}, 'cookie')
        self.assertEqual(self.sent[-1]['type'], 'call_service')

    def test_cancel_and_disconnect_leave_device_unapproved(self):
        step = self.call('pair', {'candidate_id': devices.key(self.entities[0])})
        self.call('pair-cancel', {'flow_id': step['flow_id']})
        self.assertFalse(devices.approvals(backend))
        step = self.call('pair', {'candidate_id': devices.key(self.entities[0])})
        self.states[0]['state'] = 'unavailable'
        with self.assertRaises(backend.Failure):
            self.call('pair-step', {'flow_id': step['flow_id'], 'values': {'selection': devices.key(self.entities[0])}})
        self.assertFalse(devices.approvals(backend))

    def test_lg_requires_authorization_then_readiness_then_confirmation(self):
        form = {'type': 'form', 'handler': 'webostv', 'flow_id': 'lg', 'data_schema': []}
        with patch.object(backend, 'request', return_value=form):
            self.call('pair', {'flow_id': 'lg'})
        with patch.object(backend, 'request', side_effect=[form, form | {'errors': {'base': 'error_pairing'}}]):
            failed = self.call('pair-step', {'flow_id': 'lg', 'values': {}})
        self.assertTrue(failed['errors'])
        self.assertFalse(devices.approvals(backend))
        self.entries.append({'entry_id': 'webos', 'domain': 'webostv', 'state': 'setup_in_progress'})
        self.entities.append(self.entity('lg', 'webos', 'one'))
        self.states.append(self.tv('lg'))
        success = {'type': 'create_entry', 'handler': 'webostv', 'title': 'LG TV', 'result': {'entry_id': 'webos'}}
        with patch.object(backend, 'request', side_effect=[form, success]):
            waiting = self.call('pair-step', {'flow_id': 'lg', 'values': {}})
        self.assertEqual(waiting['type'], 'progress')
        self.assertFalse(devices.approvals(backend))
        self.entries[-1]['state'] = 'loaded'
        step = self.call('pair-status', {'flow_id': 'lg'})
        self.assertEqual(step['phase'], 'confirm')
        self.assertFalse(devices.approvals(backend))
        self.call('pair-step', {'flow_id': 'lg', 'values': {'selection': devices.key(self.entities[-1])}})
        snapshot, _ = backend.perform('snapshot', {}, 'cookie')
        self.assertEqual([s['entity_id'] for s in snapshot['states']], ['media_player.lg'])

    def test_approval_survives_session_reset_and_entity_rename_without_adding_new_tvs(self):
        devices.approve(backend, devices.key(self.entities[0]))
        backend.save_state({})
        self.entities[0]['entity_id'] = 'media_player.renamed'
        self.states[0]['entity_id'] = 'media_player.renamed'
        self.entities.append(self.entity('new_tv', 'cast', 'three'))
        self.states.append(self.tv('new_tv'))
        snapshot, _ = backend.perform('snapshot', {}, 'cookie')
        self.assertEqual([s['entity_id'] for s in snapshot['states']], ['media_player.renamed'])

    def test_failed_core_result_never_grants_approval(self):
        with self.assertRaises(backend.Failure):
            discovery.finish_flow(backend, self.state, {'type': 'create_entry', 'handler': 'webostv'})
        self.assertFalse(devices.approvals(backend))


if __name__ == '__main__':
    unittest.main()
