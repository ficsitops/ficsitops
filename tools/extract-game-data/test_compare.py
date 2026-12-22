import copy
import json
from pathlib import Path
import unittest

from compare import compare, report


SAMPLE = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "synthetic" / "dataset.json"


class CompareTest(unittest.TestCase):
    def setUp(self):
        self.old = json.loads(SAMPLE.read_text(encoding="utf-8"))

    def test_same_dataset_has_no_changes(self):
        self.assertEqual(compare(self.old, copy.deepcopy(self.old)), {})
        self.assertIn("No mechanics changed.", report(self.old, self.old, {}))

    def test_lists_added_removed_and_changed_records(self):
        new = copy.deepcopy(self.old)
        removed, changed = sorted(new["recipes"])[:2]
        del new["recipes"][removed]
        new["recipes"][changed]["cycleSeconds"] = 999
        new["items"]["Desc_New_C"] = {"name": "New"}
        new["transport"][0]["nominalItemsPerMinute"] += 1
        found = compare(self.old, new)
        self.assertEqual(found["recipes"], {"added": [], "removed": [removed], "changed": [changed]})
        self.assertEqual(found["items"]["added"], ["Desc_New_C"])
        self.assertEqual(found["transport"]["changed"], [new["transport"][0]["buildingId"]])


if __name__ == "__main__":
    unittest.main()
