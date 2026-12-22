import argparse
import codecs
from collections import Counter
import json
from pathlib import Path


def read_groups(path):
    raw = path.read_bytes()
    encoding = "utf-8"
    if raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        encoding = "utf-16"
    elif raw.startswith(codecs.BOM_UTF8):
        encoding = "utf-8-sig"
    groups = json.loads(raw.decode(encoding))
    if not isinstance(groups, list) or not groups:
        raise ValueError("Expected a nonempty array of native-class groups")
    return groups, encoding


def native_name(group):
    return group["NativeClass"].rsplit(".", 1)[-1].rstrip("'\"")


def inspect(path, selected_groups):
    groups, encoding = read_groups(path)
    counts = Counter()
    fields = {}
    names = Counter()
    selected_groups = set(selected_groups)
    for group in groups:
        native = native_name(group)
        entries = group["Classes"]
        if not isinstance(entries, list):
            raise ValueError(f"Expected a Classes array in {native}")
        counts[native] += len(entries)
        for entry in entries:
            names[entry["ClassName"]] += 1
            if native in selected_groups:
                fields.setdefault(native, Counter()).update(entry.keys())
    return {
        "encoding": encoding,
        "nativeGroups": len(groups),
        "records": sum(counts.values()),
        "duplicateClassNames": sum(count > 1 for count in names.values()),
        "classCounts": dict(counts),
        "fieldPresence": fields,
        "unmatchedFieldGroups": sorted(selected_groups - counts.keys()),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("docs", type=Path, help="Path to a locale export or legacy Docs.json")
    parser.add_argument("--fields", action="append", default=[], metavar="NATIVE_CLASS")
    args = parser.parse_args()
    print(json.dumps(inspect(args.docs, args.fields), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
