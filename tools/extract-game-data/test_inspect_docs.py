import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from inspect_docs import inspect


class InspectDocsTests(unittest.TestCase):
    def test_encodings_and_duplicate_names(self):
        groups = [
            {
                "NativeClass": "/Script/CoreUObject.Class'/Script/Example.Recipe'",
                "Classes": [{"ClassName": "Recipe_A_C", "Duration": "2"}],
            },
            {
                "NativeClass": "/Script/Example.Item",
                "Classes": [{"ClassName": "Recipe_A_C"}],
            },
        ]
        with TemporaryDirectory() as directory:
            path = Path(directory) / "docs.json"
            for encoding in ("utf-16", "utf-8-sig", "utf-8"):
                with self.subTest(encoding=encoding):
                    path.write_text(json.dumps(groups), encoding=encoding)
                    result = inspect(path, ["Recipe", "Missing"])
                    self.assertEqual(result["encoding"], encoding)
                    self.assertEqual(result["nativeGroups"], 2)
                    self.assertEqual(result["records"], 2)
                    self.assertEqual(result["duplicateClassNames"], 1)
                    self.assertEqual(result["classCounts"], {"Recipe": 1, "Item": 1})
                    self.assertEqual(
                        result["fieldPresence"], {"Recipe": {"ClassName": 1, "Duration": 1}}
                    )
                    self.assertEqual(result["unmatchedFieldGroups"], ["Missing"])

    def test_invalid_root(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "docs.json"
            path.write_text("{}", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "native-class groups"):
                inspect(path, [])


if __name__ == "__main__":
    unittest.main()
