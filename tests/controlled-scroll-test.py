import unittest
from pathlib import Path
from controlled_scroll import SITE, instrument, check_dispatch


class ControlledScroll(unittest.TestCase):
    def test_only_test_page_acquires_the_step_function(self):
        source = (Path(__file__).resolve().parents[1]/'ui/flow.js').read_text()
        version = instrument(source)
        self.assertNotIn('window.advanceFlowProbe', source)
        self.assertEqual(version.count(SITE), 1)
        self.assertIn('cancelAnimationFrame(frame);\n    update();', version)
        for other in ['', SITE+SITE, version]:
            with self.assertRaises(ValueError):
                instrument(other)

    def test_controlled_steps_cannot_pass_visible_checks(self):
        frames = 'continuous frame callbacks 7'
        steps = 'controlled scroll steps 15'
        check_dispatch(frames, False)
        check_dispatch(steps, True)
        for controlled in [True, False]:
            for value in [frames if controlled else steps, 'controlled scroll steps 14',
                          'continuous frame callbacks 0', '', frames+'\n'+steps]:
                with self.assertRaises(ValueError):
                    check_dispatch(value, controlled)


if __name__ == '__main__':
    unittest.main()
