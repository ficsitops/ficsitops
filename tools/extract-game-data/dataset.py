import argparse
import hashlib
import json
import math
from pathlib import Path


SCHEMA_VERSION = 1
FAMILIES = {
    "items",
    "recipes.automated",
    "buildings.manufacturers",
    "construction",
    "extraction",
    "generators",
    "schematics",
    "transport",
}
UNSUPPORTED = {"extraction": [], "generators": [], "schematics": {}, "transport": []}
TOP_LEVEL = {
    "schemaVersion",
    "datasetId",
    "coverage",
    "game",
    "mechanicsRevision",
    "items",
    "recipes",
    "buildings",
    *UNSUPPORTED,
}


def canonical_bytes(value):

    def normalize(node):
        if isinstance(node, dict):
            return {key: normalize(item) for key, item in node.items()}
        if isinstance(node, (list, tuple)):
            return [normalize(item) for item in node]
        if isinstance(node, float):
            if not math.isfinite(node):
                raise ValueError("Numbers must be finite")
            if node.is_integer():
                node = int(node)
            elif abs(node) < 1e-4:
                raise ValueError(f"{node!r} has no agreed canonical spelling")
        if isinstance(node, int) and abs(node) > 2**53 - 1:
            raise ValueError(f"{node!r} exceeds the safe integer range")
        return node

    text = json.dumps(normalize(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return text.encode("utf-8")


def compute_id(dataset):
    payload = {key: value for key, value in dataset.items() if key != "datasetId"}
    return "sha256:" + hashlib.sha256(canonical_bytes(payload)).hexdigest()


def validate(dataset):
    problems = []

    def report(code, record, path, message):
        problems.append({"code": code, "record": record, "path": path, "message": message})

    def number(value, record, path, minimum=0, exclusive=False):
        ok = isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
        if not ok or value < minimum or (exclusive and value == minimum):
            bound = ">" if exclusive else ">="
            report("number.range", record, path, f"Expected a finite number {bound} {minimum}")
            return False
        return True

    def choice(value, allowed, record, path):
        if value not in allowed:
            report("enum.unknown", record, path, f"Expected one of {sorted(allowed)}")
            return False
        return True

    def availability(value, record):
        if choice(value.get("kind"), {"always", "unknown", "grant"}, record, "availability.kind"):
            if value["kind"] == "grant":
                for schematic in value["schematicIds"]:
                    if schematic not in dataset["schematics"]:
                        report("reference.schematic", record, "availability", f"Missing {schematic}")

    if not isinstance(dataset, dict) or dataset.get("schemaVersion") != SCHEMA_VERSION:
        report("schema.version", None, "schemaVersion", f"Expected schema version {SCHEMA_VERSION}")
        return problems
    if set(dataset) != TOP_LEVEL:
        report("schema.keys", None, "", f"Unexpected or missing keys: {sorted(set(dataset) ^ TOP_LEVEL)}")
        return problems
    try:
        expected_id = compute_id(dataset)
    except ValueError as error:
        report("number.canonical", None, "", str(error))
        return problems
    if dataset["datasetId"] != expected_id:
        report("dataset.id", None, "datasetId", "Identity does not match the payload")
    for family in dataset["coverage"]:
        choice(family, FAMILIES, None, "coverage")
    for key, empty in UNSUPPORTED.items():
        if key not in dataset["coverage"] and dataset[key] != empty:
            report("coverage.mismatch", None, key, "Records present for an uncovered family")

    items, recipes, buildings = dataset["items"], dataset["recipes"], dataset["buildings"]
    try:
        for key, item in items.items():
            if choice(item["form"], {"solid", "liquid", "gas"}, key, "form"):
                if item["unit"] != ("item" if item["form"] == "solid" else "m3"):
                    report("item.unit", key, "unit", "Unit does not match form")
            if "stackSize" in item:
                number(item["stackSize"], key, "stackSize", exclusive=True)
            if item["fuelEnergyMjPerUnit"] is not None:
                number(item["fuelEnergyMjPerUnit"], key, "fuelEnergyMjPerUnit")
            if choice(item["sink"]["kind"], {"allowed", "blocked", "unknown"}, key, "sink.kind"):
                if item["sink"]["kind"] == "allowed":
                    number(item["sink"]["points"], key, "sink.points", exclusive=True)
                    if item["form"] != "solid":
                        report("item.sink", key, "sink", "Fluids cannot enter an AWESOME Sink")

        for key, recipe in recipes.items():
            choice(recipe["kind"], {"craft", "construction", "customization", "unclassified"}, key, "kind")
            choice(recipe["variant"], {"standard", "alternate", "unknown"}, key, "variant")
            choice(recipe["content"], {"base", "seasonal", "dlc", "unknown"}, key, "content")
            availability(recipe["availability"], key)
            if recipe["cycleSeconds"] is not None:
                number(recipe["cycleSeconds"], key, "cycleSeconds", exclusive=True)
            if not recipe["outputs"]:
                report("recipe.outputs", key, "outputs", "Expected at least one output")
            for side in ("inputs", "outputs"):
                seen = set()
                for index, amount in enumerate(recipe[side]):
                    path = f"{side}[{index}]"
                    number(amount["amount"], key, path + ".amount", exclusive=True)
                    if amount["itemId"] not in items:
                        report("reference.item", key, path + ".itemId", f"Missing {amount['itemId']}")
                    if amount["itemId"] in seen:
                        report("recipe.duplicateItem", key, path, f"Repeated {amount['itemId']}")
                    seen.add(amount["itemId"])
            machines = [s["buildingId"] for s in recipe["stations"] if s["kind"] == "machine"]
            if len(set(machines)) != len(machines):
                report("recipe.duplicateStation", key, "stations", "Repeated machine")
            if recipe["kind"] == "craft" and not machines:
                report("recipe.station", key, "stations", "Automated recipe has no machine")
            if machines and recipe["cycleSeconds"] is None:
                report("recipe.cycle", key, "cycleSeconds", "Automated recipe needs a duration")
            for index, station in enumerate(recipe["stations"]):
                kinds = {"machine", "hand", "equipmentWorkshop", "buildGun", "unsupported"}
                choice(station["kind"], kinds, key, f"stations[{index}].kind")
                if station["kind"] == "machine" and station["buildingId"] not in buildings:
                    report("reference.building", key, f"stations[{index}]", f"Missing {station['buildingId']}")
            if recipe["variablePower"] is not None:
                number(recipe["variablePower"]["constantMw"], key, "variablePower.constantMw")
                number(recipe["variablePower"]["spanMw"], key, "variablePower.spanMw")

        for key, building in buildings.items():
            availability(building["availability"], key)
            if building["manufacturingSpeed"] is not None:
                number(building["manufacturingSpeed"], key, "manufacturingSpeed", exclusive=True)
            clock = building["clock"]
            if choice(clock["kind"], {"fixed", "adjustable", "unknown"}, key, "clock.kind"):
                if clock["kind"] == "adjustable":
                    low, high = clock["ratio"]["min"], clock["ratio"]["max"]
                    limit = clock["withoutShardsMax"] + clock["incrementPerShard"] * clock["maxShards"]
                    if not 0 < low <= clock["withoutShardsMax"] <= high or not math.isclose(high, limit):
                        report("building.clock", key, "clock", "Clock limits are inconsistent")
            boost = building["amplification"]
            if choice(boost["kind"], {"none", "unknown", "output"}, key, "amplification.kind"):
                if boost["kind"] == "output":
                    for field in ("slots", "incrementPerSlot", "powerExponent"):
                        number(boost[field], key, f"amplification.{field}", exclusive=True)
            power = building["activePower"]
            if choice(power["kind"], {"fixed", "recipeVariable", "unknown"}, key, "activePower.kind"):
                if power["kind"] != "unknown":
                    number(power["clockExponent"], key, "activePower.clockExponent", exclusive=True)
                if power["kind"] == "fixed":
                    makes = "manufacturer" in building["roles"]
                    number(power["baseMw"], key, "activePower.baseMw", exclusive=makes)
                if power["kind"] == "recipeVariable":
                    profiles = {"linearRamp", "stepSequence", "unknown"}
                    choice(power["profile"], profiles, key, "activePower.profile")

        def amounts(rows, record, path):
            for index, row in enumerate(rows):
                number(row["amount"], record, f"{path}[{index}].amount", exclusive=True)
                if row["itemId"] not in items:
                    report("reference.item", record, f"{path}[{index}].itemId", f"Missing {row['itemId']}")

        for key, building in buildings.items():
            rows = building["construction"]
            if rows and "construction" not in dataset["coverage"]:
                report("coverage.mismatch", key, "construction", "Records present for an uncovered family")
            if len({row["recipeId"] for row in rows}) != len(rows):
                report("construction.duplicate", key, "construction", "Repeated recipe")
            for index, row in enumerate(rows):
                count = row["outputCount"]
                if type(count) is not int or count < 1:
                    report(
                        "construction.count", key, f"construction[{index}].outputCount", "Expected a positive integer"
                    )
                if not row["costs"]:
                    report("construction.costs", key, f"construction[{index}].costs", "Expected at least one cost")
                amounts(row["costs"], key, f"construction[{index}].costs")

        placed = set()
        for row in dataset["extraction"]:
            key = row["buildingId"]
            if (key, row["placement"], row["itemId"]) in placed:
                report("extraction.duplicate", key, "itemId", f"Repeated {row['itemId']}")
            placed.add((key, row["placement"], row["itemId"]))
            choice(row["placement"], {"node", "waterBody", "wellSatellite"}, key, "placement")
            for field in ("buildingId", "clockOwner"):
                if row[field] not in buildings:
                    report("reference.building", key, field, f"Missing {row[field]}")
            if row["itemId"] not in items:
                report("reference.item", key, "itemId", f"Missing {row['itemId']}")
            number(row["outputPerCycle"], key, "outputPerCycle", exclusive=True)
            number(row["cycleSeconds"], key, "cycleSeconds", exclusive=True)
            purity = row["purityMultiplier"]
            if (purity is None) != (row["placement"] == "waterBody"):
                report("extraction.purity", key, "purityMultiplier", "Purity applies to nodes and wells only")
            elif purity is not None:
                for level in ("impure", "normal", "pure"):
                    number(purity[level], key, f"purityMultiplier.{level}", exclusive=True)

        carriers = [row["buildingId"] for row in dataset["transport"]]
        if len(set(carriers)) != len(carriers):
            report("transport.duplicate", None, "transport", "Repeated building")
        for row in dataset["transport"]:
            key = row["buildingId"]
            if key not in buildings:
                report("reference.building", key, "buildingId", f"Missing {key}")
            if choice(row["kind"], {"belt", "lift", "pipe"}, key, "kind"):
                field = "nominalM3PerMinute" if row["kind"] == "pipe" else "nominalItemsPerMinute"
                number(row[field], key, field, exclusive=True)
            segments = row["segmentCosts"]
            if len({segment["recipeId"] for segment in segments}) != len(segments):
                report("transport.duplicate", key, "segmentCosts", "Repeated recipe")
            for index, segment in enumerate(segments):
                path = f"segmentCosts[{index}]"
                number(segment["metersPerSegment"], key, path + ".metersPerSegment", exclusive=True)
                if not segment["costs"]:
                    report("construction.costs", key, path + ".costs", "Expected at least one cost")
                amounts(segment["costs"], key, path + ".costs")
            if key in buildings and buildings[key]["construction"]:
                report("transport.doubleCount", key, "construction", "Length-based assets have no per-building bill")

        producers = [row["buildingId"] for row in dataset["generators"]]
        if len(set(producers)) != len(producers):
            report("generator.duplicate", None, "generators", "Repeated building")
        for row in dataset["generators"]:
            key = row["buildingId"]
            if key not in buildings:
                report("reference.building", key, "buildingId", f"Missing {key}")
            if not choice(row["kind"], {"fuel", "geothermal", "gridAugmenter", "unsupported"}, key, "kind"):
                continue
            if row["kind"] == "fuel":
                number(row["basePowerMw"], key, "basePowerMw", exclusive=True)
                choice(row["dispatch"], {"demandLimited", "nameplate"}, key, "dispatch")
                for index, mode in enumerate(row["fuelModes"]):
                    path = f"fuelModes[{index}]"
                    number(mode["energyMjPerUnit"], key, path + ".energyMjPerUnit", exclusive=True)
                    fuel = items.get(mode["fuelItemId"])
                    if fuel is None:
                        report("reference.item", key, path, f"Missing {mode['fuelItemId']}")
                    elif fuel["fuelEnergyMjPerUnit"] != mode["energyMjPerUnit"]:
                        report("generator.energy", key, path, "Disagrees with the fuel item")
                    amounts(mode["supplementalPerMinuteAtBase"], key, path + ".supplementalPerMinuteAtBase")
                    amounts(mode["outputsPerFuelUnit"], key, path + ".outputsPerFuelUnit")
            elif row["kind"] == "gridAugmenter":
                number(row["basePowerMw"], key, "basePowerMw", exclusive=True)
                for index, mode in enumerate(row["modes"]):
                    number(mode["gridBoostRatio"], key, f"modes[{index}].gridBoostRatio", exclusive=True)
                    amounts(mode["consumedPerMinute"], key, f"modes[{index}].consumedPerMinute")
            elif row["kind"] == "geothermal":
                for level in ("impure", "normal", "pure"):
                    if not 0 <= row["baseRangesMw"][level]["min"] <= row["baseRangesMw"][level]["max"]:
                        report("number.range", key, f"baseRangesMw.{level}", "Expected an ordered range")

        if "schematics" in dataset["coverage"]:
            granters = {}
            for key, schematic in dataset["schematics"].items():
                kinds = {"milestone", "mam", "hardDriveAlternate", "tutorial", "shop", "other"}
                choice(schematic["kind"], kinds, key, "kind")
                if schematic["tier"] is not None:
                    number(schematic["tier"], key, "tier")
                pending = [schematic["prerequisites"]]
                while pending:
                    node = pending.pop()
                    if not choice(node["kind"], {"completed", "all", "any", "unknown"}, key, "prerequisites"):
                        continue
                    if node["kind"] in ("all", "any"):
                        pending.extend(node["conditions"])
                    elif node["kind"] == "completed" and node["schematicId"] not in dataset["schematics"]:
                        report("reference.schematic", key, "prerequisites", f"Missing {node['schematicId']}")
                    elif node["kind"] == "unknown" and not node["diagnosticCode"]:
                        report("schematic.diagnostic", key, "prerequisites", "Expected a diagnostic code")
                for index, cost in enumerate(schematic["costs"]):
                    number(cost["amount"], key, f"costs[{index}].amount", exclusive=True)
                    if cost["itemId"] not in items:
                        report("reference.item", key, f"costs[{index}].itemId", f"Missing {cost['itemId']}")
                listed = [cost["itemId"] for cost in schematic["costs"]]
                for index, cost in enumerate(schematic["unresolvedCosts"]):
                    path = f"unresolvedCosts[{index}]"
                    if cost["amount"] is not None:
                        number(cost["amount"], key, path + ".amount", exclusive=True)
                    if cost["classId"] in items:
                        report("schematic.resolvableCost", key, path, f"{cost['classId']} is a known item")
                    listed.append(cost["classId"])
                if len(set(listed)) != len(listed):
                    report("schematic.duplicateCost", key, "costs", "Repeated cost item")
                for recipe in schematic["grantsRecipes"]:
                    granters.setdefault(recipe, set()).add(key)
                    if recipe not in recipes:
                        report("reference.recipe", key, "grantsRecipes", f"Missing {recipe}")
                for other in schematic["grantsSchematics"]:
                    if other not in dataset["schematics"]:
                        report("reference.schematic", key, "grantsSchematics", f"Missing {other}")
                for capability in schematic["capabilities"]:
                    choice(capability, {"overclock", "amplification"}, key, "capabilities")
            for key, recipe in recipes.items():
                value = recipe["availability"]
                if value["kind"] == "grant" and set(value["schematicIds"]) != granters.get(key, set()):
                    report("availability.mismatch", key, "availability", "Disagrees with schematic grants")
    except (KeyError, TypeError, AttributeError) as error:
        report("schema.shape", None, "", f"Malformed record: {type(error).__name__}: {error}")
    return problems


def main():
    parser = argparse.ArgumentParser(description="Validate a normalized dataset bundle.")
    parser.add_argument("dataset", type=Path)
    path = parser.parse_args().dataset
    problems = validate(json.loads(path.read_text(encoding="utf-8")))
    print(json.dumps({"valid": not problems, "problems": problems}, indent=2))
    return bool(problems)


if __name__ == "__main__":
    raise SystemExit(main())
