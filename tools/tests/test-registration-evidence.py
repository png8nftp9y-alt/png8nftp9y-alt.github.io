import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location('evidence',pathlib.Path(__file__).parents[1]/'verify-registration-evidence.py')
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class EvidenceTests(unittest.TestCase):
    def test_fitp_requires_official_date_not_capture_date(self):
        snapshot={'competitionId':'one','startDate':'2026-12-05','fetchedAt':'2026-11-30T12:00:00Z','participants':[{'full1':'Previous','membershipCard':'1','subscriptionDate':'2026-11-29T12:00:00'},{'full1':'New','membershipCard':'2','subscriptionDate':'2026-11-30T13:00:00'}]}
        rows=module.candidates({'tournaments':{'one':snapshot}},'fitp','2026-11-30')
        self.assertEqual([x['player'] for x in rows],['New'])
        self.assertEqual(rows[0]['officialRegistrationDate'],'2026-11-30T13:00:00')

    def test_acceptance_never_claims_registration_date_and_excludes_withdrawal(self):
        participants=[{'participantId':'1','playerName':'Active','code':'MD'},{'participantId':'2','playerName':'Withdrawn','code':'W'}]
        rows=module.candidates({'tournaments':{'one':{'competitionId':'one','startDate':'2026-12-05','participants':participants}}},'tennis-europe','2026-11-30')
        self.assertEqual([x['player'] for x in rows],['Active'])
        self.assertIsNone(rows[0]['officialRegistrationDate'])

    def test_future_fitp_is_preferred_over_post_event_administrative_rows(self):
        def snapshot(start,name):
            return {'competitionId':name,'startDate':start,'participants':[{'full1':name,'membershipCard':name,'subscriptionDate':'2026-11-30T12:00:00'}]}
        rows=module.candidates({'tournaments':{'old':snapshot('2026-11-26','Old'),'future':snapshot('2026-12-05','Future')}},'fitp','2026-11-30')
        self.assertEqual(rows[0]['player'],'Future')

    def test_itf_current_native_presence(self):
        rows=module.candidates({'participants':[{'worldTennisId':'800123456','name':'Active','competitionId':'J-1','startDate':'2026-12-05','acceptanceCode':'Q'},{'worldTennisId':'800123457','name':'Withdrawn','startDate':'2026-12-05','withdrawn':True}]},'itf','2026-11-30')
        self.assertEqual([x['nativeId'] for x in rows],['800123456'])

if __name__ == '__main__':
    unittest.main()
