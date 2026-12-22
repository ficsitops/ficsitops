import argparse
import json
from pathlib import Path


KEYS = {
    "extraction": ("buildingId", "itemId"),
    "generators": ("buildingId",),
    "transport": ("buildingId",),
}


def records(dataset, family):
    value = dataset.get(family, {})
    if isinstance(value, dict):
        return value
    fields = KEYS[family]
    return {"/".join(str(record.get(field)) for field in fields): record for record in value}


def compare(old, new):
    changes = {}
    for family in ["items", "recipes", "buildings", "schematics", *KEYS]:
        before, after = records(old, family), records(new, family)
        changed = sorted(key for key in before.keys() & after.keys() if before[key] != after[key])
        found = {
            "added": sorted(after.keys() - before.keys()),
            "removed": sorted(before.keys() - after.keys()),
            "changed": changed,
        }
        if any(found.values()):
            changes[family] = found
    return changes


def report(old, new, changes):
    lines = [f"{old['game']['version']} ({old['datasetId'][:19]}) -> {new['game']['version']} ({new['datasetId'][:19]})"]
    if not changes:
        lines.append("No mechanics changed.")
    for family, found in changes.items():
        lines.append(f"{family}: {', '.join(f'{len(ids)} {kind}' for kind, ids in found.items() if ids)}")
        for kind, ids in found.items():
            lines.extend(f"  {kind} {key}" for key in ids)
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="List what changed between two datasets")
    parser.add_argument("old", type=Path)
    parser.add_argument("new", type=Path)
    args = parser.parse_args()
    old, new = (json.loads(path.read_text(encoding="utf-8")) for path in (args.old, args.new))
    print(report(old, new, compare(old, new)))


if __name__ == "__main__":
    main()
