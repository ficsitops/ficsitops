import copy
import json
from pathlib import Path
import random
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from build_synthetic import GAME, TARGET, groups, legacy, render
from dataset import canonical_bytes, compute_id, validate
from normalize import discover, display_names, normalize
from progression import is_met, schematic_states, unlock_states
from unreal_value import UnrealValueError, class_id, parse


def completed(schematic):
    return {"kind": "completed", "schematicId": schematic}


class UnrealValueTests(unittest.TestCase):
    def test_current_and_legacy_references(self):
        for text in (
            "\"/Script/Engine.BlueprintGeneratedClass'/Game/A-b/Desc_A.Desc_A_C'\"",
            "BlueprintGeneratedClass'\"/Game/A-b/Desc_A.Desc_A_C\"'",
            '"/Game/A-b/Desc_A.Desc_A_C"',
            "/Game/A-b/Desc_A.Desc_A_C",
        ):
            with self.subTest(text=text):
                self.assertEqual(class_id(parse(f"((ItemClass={text},Amount=3))")[0]["ItemClass"]), "Desc_A_C")

    def test_scalars_and_nesting(self):
        self.assertEqual(parse("()"), [])
        self.assertEqual(parse('("a, (b)=c","d\\"e")'), ["a, (b)=c", 'd"e'])
        self.assertEqual(parse("(A=1,B=(X=-0.5,Y=(1,2)))"), {"A": "1", "B": {"X": "-0.5", "Y": ["1", "2"]}})

    def test_malformed(self):
        for text in ("", "(", "(A=1", "(A=1))", "(A=1,A=2)", "(A=1,2)", "(1,)", "(,1)", "(A=)", "(a b)", '("a)'):
            with self.subTest(text=text), self.assertRaises(UnrealValueError):
                parse(text)
        for text in ("None", "Desc_A_C", "(INVALID)", "/Game/NoObject"):
            with self.subTest(text=text), self.assertRaises(UnrealValueError):
                class_id(text)


class NormalizerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset, cls.report = normalize(groups(), GAME)

    def codes(self, record):
        return {(d["action"], d["code"]) for d in self.report["diagnostics"] if d["record"] == record}

    def test_names_follow_the_dataset_and_stay_out_of_it(self):
        export = groups()
        export[0]["Classes"].append({"ClassName": "Desc_NotInDataset_C", "mDisplayName": "Hidden"})
        export[0]["Classes"].append({"ClassName": "Desc_NullName_C", "mDisplayName": None})
        plate = next(
            entry for group in export for entry in group["Classes"] if entry["ClassName"] == "Desc_SynthPlate_C"
        )
        plate["mDisplayName"] = None
        named = display_names(export, self.dataset, "en-US")
        self.assertNotIn("Desc_SynthPlate_C", named["names"])
        self.assertEqual((named["datasetId"], named["locale"]), (self.dataset["datasetId"], "en-US"))
        self.assertEqual(named["names"]["Recipe_SynthPlate_C"], "Synthetic SynthPlate")
        self.assertNotIn("Desc_NotInDataset_C", named["names"])
        self.assertNotIn(b"Synthetic SynthPlate", canonical_bytes(self.dataset))

    def test_committed_fixture_is_current(self):
        for name, content in render().items():
            with self.subTest(name=name):
                self.assertEqual((TARGET / name).read_bytes(), content)

    def test_units_and_every_output(self):
        recipe = self.dataset["recipes"]["Recipe_SynthMash_C"]
        self.assertEqual(
            recipe["inputs"],
            [{"itemId": "Desc_SynthBrine_C", "amount": 6}, {"itemId": "Desc_SynthOre_C", "amount": 4}],
        )
        self.assertEqual(
            recipe["outputs"],
            [{"itemId": "Desc_SynthMash_C", "amount": 5}, {"itemId": "Desc_SynthSlag_C", "amount": 1}],
        )
        vapor = self.dataset["items"]["Desc_SynthVapor_C"]
        self.assertEqual((vapor["form"], vapor["unit"], vapor["fuelEnergyMjPerUnit"]), ("gas", "m3", 2000))
        self.assertEqual(self.dataset["recipes"]["Recipe_SynthVapor_C"]["outputs"][0]["amount"], 1.5)

    def test_sinks(self):
        items = self.dataset["items"]
        self.assertEqual(items["Desc_SynthOre_C"]["sink"], {"kind": "allowed", "points": 7})
        self.assertEqual(items["Desc_SynthBrine_C"]["sink"], {"kind": "blocked"})
        self.assertEqual(items["Desc_SynthSlag_C"]["sink"], {"kind": "unknown"})
        self.assertEqual(items["Desc_SynthToken_C"]["sink"], {"kind": "unknown"})

    def test_buildings(self):
        press = self.dataset["buildings"]["Build_SynthPress_C"]
        self.assertEqual(press["clock"]["ratio"], {"min": 0.01, "max": 2.5})
        self.assertEqual(press["amplification"]["slots"], 1)
        self.assertEqual(press["activePower"], {"kind": "fixed", "baseMw": 5, "clockExponent": 1.25})
        assumed = {a["path"] for a in self.report["assumptions"] if a["record"] == "Build_SynthPress_C"}
        self.assertEqual(assumed, {"clock.maxShards", "amplification.slots"})
        self.assertEqual(self.dataset["buildings"]["Build_SynthMixer_C"]["amplification"]["slots"], 2)
        self.assertEqual(self.dataset["buildings"]["Build_SynthPacker_C"]["amplification"], {"kind": "none"})
        self.assertEqual(self.dataset["buildings"]["Build_SynthCollider_C"]["activePower"]["profile"], "unknown")

    def test_unsupported_records_are_reported(self):
        for record, code in (
            ("Desc_SynthBroken_C", "item.form"),
            ("Desc_SynthMystery_C", "item.unknownGroup"),
            ("Recipe_SynthUnknownStation_C", "recipe.unsupportedStation"),
            ("Recipe_SynthMissingItem_C", "reference.item"),
            ("Recipe_SynthNoDuration_C", "recipe.cycle"),
        ):
            with self.subTest(record=record):
                self.assertIn(("excluded", code), self.codes(record))
                self.assertNotIn(record, self.dataset["items"] | self.dataset["recipes"])
        self.assertIn(("retained", "recipe.noInputs"), self.codes("Recipe_SynthSource_C"))
        self.assertIn(("retained", "recipe.stalePower"), self.codes("Recipe_SynthStalePower_C"))
        self.assertIsNone(self.dataset["recipes"]["Recipe_SynthStalePower_C"]["variablePower"])
        self.assertEqual(self.report["recipesOutOfScope"], {"buildGun": 8, "noStation": 1})

    def test_unknown_field_event_and_syntax(self):
        export = groups()
        recipes = export[-1]["Classes"]
        recipes[0]["mNewMechanic"] = "1"
        recipes[1]["mRelevantEvents"] = "(EV_Unheard)"
        recipes[2]["mProduct"] = "((ItemClass="
        dataset, report = normalize(export, GAME)
        found = {(d["record"], d["code"]) for d in report["diagnostics"]}
        self.assertIn(("Recipe_SynthPlate_C", "recipe.unknownField"), found)
        self.assertIn(("Recipe_SynthMash_C", "recipe.event"), found)
        self.assertIn(("Recipe_SynthReclaim_C", "field.syntax"), found)
        self.assertEqual(dataset["recipes"]["Recipe_SynthMash_C"]["content"], "unknown")
        self.assertNotIn("Recipe_SynthReclaim_C", dataset["recipes"])

    def test_order_and_legacy_syntax_preserve_identity(self):
        shuffled = groups()
        rng = random.Random(7)
        rng.shuffle(shuffled)
        for group in shuffled:
            rng.shuffle(group["Classes"])
        for export in (shuffled, groups(ref=legacy, wrapped=False)):
            dataset, report = normalize(export, GAME)
            self.assertEqual(canonical_bytes(dataset), canonical_bytes(self.dataset))
            self.assertEqual(report["diagnostics"], self.report["diagnostics"])

    def test_text_change_preserves_identity_and_build_change_does_not(self):
        export = groups()
        export[-1]["Classes"][0]["mDisplayName"] = "Renamed"
        self.assertEqual(normalize(export, GAME)[0]["datasetId"], self.dataset["datasetId"])
        other = normalize(groups(), {**GAME, "changelist": 2})[0]
        self.assertNotEqual(other["datasetId"], self.dataset["datasetId"])

    def test_duplicate_class_is_fatal(self):
        export = groups()
        export[0]["Classes"].append(copy.deepcopy(export[0]["Classes"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate class name"):
            normalize(export, GAME)


class ProgressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset, cls.report = normalize(groups(), GAME)

    def states(self, *names):
        done = [f"Schematic_{name}_C" for name in names]
        return schematic_states(self.dataset, done), unlock_states(self.dataset, done)

    def test_eligible_alternate_stays_locked(self):
        schematics, recipes = self.states("SynthMilestone")
        self.assertEqual(schematics["Schematic_SynthAltSolo_C"], "eligible")
        self.assertEqual(recipes["Recipe_SynthAltPress_C"], "locked")
        recipe = self.dataset["recipes"]["Recipe_SynthAltPress_C"]
        self.assertEqual(recipe["variant"], "alternate")
        self.assertEqual(recipe["availability"], {"kind": "grant", "schematicIds": ["Schematic_SynthAltSolo_C"]})
        _, recipes = self.states("SynthMilestone", "SynthAltSolo")
        self.assertEqual(recipes["Recipe_SynthAltPress_C"], "unlocked")

    def test_one_schematic_grants_multiple_recipes(self):
        twin = self.dataset["schematics"]["Schematic_SynthAltTwin_C"]
        self.assertEqual(twin["grantsRecipes"], ["Recipe_SynthAltCast_C", "Recipe_SynthAltRoll_C"])
        schematics, recipes = self.states("SynthMilestone", "SynthAltTwin")
        self.assertEqual({recipes[key] for key in twin["grantsRecipes"]}, {"unlocked"})
        self.assertEqual(schematics["Schematic_SynthAltSolo_C"], "eligible")
        self.assertEqual(recipes["Recipe_SynthAltPress_C"], "locked")

    def test_all_and_any_prerequisites(self):
        for done, both, either in (
            ((), "blocked", "blocked"),
            (("SynthMilestone",), "blocked", "eligible"),
            (("SynthMilestone", "SynthResearch"), "eligible", "eligible"),
        ):
            with self.subTest(done=done):
                schematics, _ = self.states(*done)
                self.assertEqual(schematics["Schematic_SynthAltBoth_C"], both)
                self.assertEqual(schematics["Schematic_SynthAltEither_C"], either)

    def test_unknown_conditions(self):
        unknown = {"kind": "unknown", "diagnosticCode": "x"}
        done, missing = completed("A"), completed("B")
        for kind, conditions, expected in (
            ("all", [done, unknown], None),
            ("all", [missing, unknown], False),
            ("any", [done, unknown], True),
            ("any", [missing, unknown], None),
            ("all", [], True),
        ):
            with self.subTest(kind=kind, conditions=conditions):
                self.assertIs(is_met({"kind": kind, "conditions": conditions}, {"A"}), expected)

    def test_gates_missing_from_the_export_are_unknown(self):
        for name, code in (("SynthMilestone", "schematic.tierGate"), ("SynthResearch", "schematic.researchTree")):
            schematic = self.dataset["schematics"][f"Schematic_{name}_C"]
            self.assertEqual(schematic["prerequisites"], {"kind": "unknown", "diagnosticCode": code})

    def test_automatic_grants_and_variants(self):
        _, recipes = self.states("SynthMilestone")
        self.assertEqual(recipes["Recipe_SynthReclaim_C"], "unlocked")
        variants = {key: recipe["variant"] for key, recipe in self.dataset["recipes"].items()}
        self.assertEqual(variants["Recipe_SynthReclaim_C"], "standard")
        self.assertEqual(variants["Recipe_SynthAltFollow_C"], "alternate")
        self.assertEqual(variants["Recipe_SynthSeasonal_C"], "unknown")
        self.assertEqual(self.dataset["recipes"]["Recipe_SynthPlate_C"]["availability"], {"kind": "always"})

    def test_recipe_and_building_unlocks_are_independent(self):
        building = self.dataset["buildings"]["Build_SynthMixer_C"]["availability"]
        self.assertEqual(building, {"kind": "grant", "schematicIds": ["Schematic_SynthMilestone_C"]})
        self.assertEqual(self.dataset["buildings"]["Build_SynthPress_C"]["availability"], {"kind": "unknown"})
        overclock = self.dataset["schematics"]["Schematic_SynthOverclock_C"]
        self.assertEqual(overclock["capabilities"], ["overclock"])

    def test_unresolved_costs(self):
        schematics = self.dataset["schematics"]
        lost = schematics["Schematic_SynthLostCost_C"]
        self.assertEqual(lost["costs"], [{"itemId": "Desc_SynthPlate_C", "amount": 25}])
        self.assertEqual(lost["unresolvedCosts"], [{"classId": "Desc_SynthAbsent_C", "amount": 1}])
        shop = schematics["Schematic_SynthShop_C"]
        self.assertEqual(
            (shop["costs"], shop["unresolvedCosts"]), ([], [{"classId": "Desc_SynthAbsent_C", "amount": None}])
        )
        self.assertEqual(schematics["Schematic_SynthMilestone_C"]["unresolvedCosts"], [])
        self.assertNotIn("Desc_SynthAbsent_C", self.dataset["items"])

    def test_missing_amount_of_a_known_item_is_excluded(self):
        export = groups()
        broken = next(e for group in export for e in group["Classes"] if e["ClassName"] == "Schematic_SynthResearch_C")
        broken["mCost"] = broken["mCost"].replace(",Amount=25", "")
        dataset, _ = normalize(export, GAME)
        self.assertNotIn("Schematic_SynthResearch_C", dataset["schematics"])

    def test_excluded_route_leaves_availability_unknown(self):
        found = {(d["record"], d["code"], d["action"]) for d in self.report["diagnostics"]}
        self.assertIn(("Schematic_SynthNovel_C", "schematic.kind", "excluded"), found)
        stale = self.dataset["recipes"]["Recipe_SynthStalePower_C"]
        self.assertEqual(stale["availability"], {"kind": "unknown"})

    def test_conditional_grant_is_not_automatic(self):
        milestone = self.dataset["schematics"]["Schematic_SynthMilestone_C"]
        self.assertEqual(milestone["grantsSchematics"], ["Schematic_SynthBonus_C"])
        for done, expected in ((("SynthMilestone",), "blocked"), (("SynthMilestone", "SynthResearch"), "eligible")):
            with self.subTest(done=done):
                self.assertEqual(self.states(*done)[0]["Schematic_SynthCosmetic_C"], expected)
        found = {(d["record"], d["code"]) for d in self.report["diagnostics"]}
        self.assertIn(("Schematic_SynthCosmetic_C", "schematic.conditionalGrant"), found)


class ExtractionAndPowerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset, cls.report = normalize(groups(), GAME)
        cls.rows = {row["buildingId"]: row for row in cls.dataset["extraction"]}
        cls.generators = {row["buildingId"]: row for row in cls.dataset["generators"]}

    def altered(self, name, **fields):
        export = groups()
        entry = next(e for group in export for e in group["Classes"] if e["ClassName"] == name)
        entry.update(fields)
        dataset, report = normalize(export, GAME)
        return dataset, {(d["record"], d["code"]) for d in report["diagnostics"]}

    def test_construction_costs(self):
        buildings = self.dataset["buildings"]
        plates = {"itemId": "Desc_SynthPlate_C", "amount": 9}
        self.assertEqual(
            buildings["Build_SynthMixer_C"]["construction"],
            [{"recipeId": "Recipe_SynthMixer_C", "outputCount": 1, "costs": [plates]}],
        )
        press = {row["recipeId"]: row for row in buildings["Build_SynthPress_C"]["construction"]}
        self.assertEqual(sorted(press), ["Recipe_SynthPressSpare_C", "Recipe_SynthPress_C"])
        spare = press["Recipe_SynthPressSpare_C"]
        self.assertEqual(spare["outputCount"], 2)
        self.assertIn({"itemId": "Desc_SynthMash_C", "amount": 2.5}, spare["costs"])
        self.assertFalse(press.keys() & self.dataset["recipes"].keys())

    def test_transport(self):
        belt, lift, pipe = self.dataset["transport"]
        self.assertEqual([row["kind"] for row in (belt, lift, pipe)], ["belt", "lift", "pipe"])
        self.assertEqual((belt["nominalItemsPerMinute"], lift["nominalItemsPerMinute"]), (35, 35))
        self.assertEqual(pipe["nominalM3PerMinute"], 90)
        dataset, found = self.altered("Build_SynthPipe_C", mFlowLimit="0.000000")
        self.assertIn(("Build_SynthPipe_C", "transport.capacity"), found)
        self.assertEqual(len(dataset["transport"]), 2)

    def test_segment_costs(self):
        belt, lift, pipe = self.dataset["transport"]
        plates, slag = {"itemId": "Desc_SynthPlate_C", "amount": 1}, {"itemId": "Desc_SynthSlag_C", "amount": 5}
        self.assertEqual(
            belt["segmentCosts"],
            [
                {"recipeId": "Recipe_SynthBeltSpare_C", "metersPerSegment": 3, "costs": [slag]},
                {"recipeId": "Recipe_SynthBelt_C", "metersPerSegment": 3, "costs": [plates]},
            ],
        )
        self.assertEqual([row["metersPerSegment"] for row in lift["segmentCosts"]], [1.5])
        self.assertEqual([row["metersPerSegment"] for row in pipe["segmentCosts"]], [6])
        for row in (belt, lift, pipe):
            self.assertEqual(self.dataset["buildings"][row["buildingId"]]["construction"], [])

    def test_unreadable_segment_cost_is_missing_not_free(self):
        for name, fields, code in (
            ("Recipe_SynthLift_C", {"mIngredients": ""}, "construction.costs"),
            ("Build_SynthLift_C", {"mMeshHeight": "0.000000"}, "transport.segment"),
        ):
            with self.subTest(name=name):
                dataset, found = self.altered(name, **fields)
                self.assertEqual(dataset["transport"][1]["segmentCosts"], [])
                self.assertIn((name, code), found)
                self.assertIn(("Build_SynthLift_C", "transport.segmentMissing"), found)

    def test_unreadable_cost_is_missing_not_free(self):
        self.assertEqual(self.dataset["buildings"]["Build_SynthMiner_C"]["construction"], [])
        found = {(d["record"], d["code"]) for d in self.report["diagnostics"]}
        self.assertIn(("Recipe_SynthMiner_C", "reference.item"), found)
        self.assertIn(("Build_SynthMiner_C", "construction.missing"), found)
        dataset, found = self.altered("Recipe_SynthMixer_C", mIngredients="")
        self.assertIn(("Recipe_SynthMixer_C", "construction.costs"), found)
        self.assertEqual(dataset["buildings"]["Build_SynthMixer_C"]["construction"], [])

    def test_extraction(self):
        miner = self.rows["Build_SynthMiner_C"]
        self.assertEqual((miner["placement"], miner["itemId"]), ("node", "Desc_SynthOre_C"))
        self.assertEqual(60 * miner["outputPerCycle"] / miner["cycleSeconds"], 40)
        self.assertEqual(miner["purityMultiplier"], {"impure": 0.5, "normal": 1, "pure": 2})
        pump = self.rows["Build_SynthPump_C"]
        self.assertEqual(
            (pump["placement"], pump["outputPerCycle"], pump["purityMultiplier"]), ("waterBody", 1.5, None)
        )

    def test_well_clock_belongs_to_the_controller(self):
        satellite = self.rows["Build_SynthSatellite_C"]
        self.assertEqual(satellite["clockOwner"], "Build_SynthPressurizer_C")
        buildings = self.dataset["buildings"]
        self.assertEqual(buildings["Build_SynthSatellite_C"]["activePower"]["baseMw"], 0)
        self.assertEqual(buildings["Build_SynthSatellite_C"]["clock"], {"kind": "unknown"})
        self.assertEqual(buildings["Build_SynthPressurizer_C"]["activePower"]["baseMw"], 70)
        self.assertEqual(buildings["Build_SynthPressurizer_C"]["roles"], ["wellController"])

    def test_fuel_supplement_and_waste(self):
        reactor = self.generators["Build_SynthReactor_C"]
        mode = reactor["fuelModes"][0]
        burn = 60 * reactor["basePowerMw"] / mode["energyMjPerUnit"]
        self.assertEqual(burn, 9)
        self.assertEqual(mode["supplementalPerMinuteAtBase"], [{"itemId": "Desc_SynthBrine_C", "amount": 36}])
        self.assertEqual(burn * mode["outputsPerFuelUnit"][0]["amount"], 36)
        self.assertEqual(self.generators["Build_SynthBurner_C"]["fuelModes"][0]["energyMjPerUnit"], 500)

    def test_geothermal_and_augmenter(self):
        ranges = self.generators["Build_SynthVent_C"]["baseRangesMw"]
        self.assertEqual(ranges["impure"], {"min": 20, "max": 60})
        self.assertEqual(ranges["normal"], {"min": 40, "max": 120})
        self.assertEqual(ranges["pure"], {"min": 80, "max": 240})
        modes = self.generators["Build_SynthBooster_C"]["modes"]
        self.assertEqual([mode["gridBoostRatio"] for mode in modes], [0.1, 0.4])
        self.assertEqual(modes[1]["consumedPerMinute"], [{"itemId": "Desc_SynthBoostFuel_C", "amount": 4}])
        self.assertEqual(self.dataset["buildings"]["Build_SynthBooster_C"]["clock"], {"kind": "fixed", "ratio": 1})

    def test_inconsistent_records_are_reported(self):
        dataset, found = self.altered("Desc_SynthRod_C", mAmountOfWaste="5")
        self.assertIn(("Build_SynthReactor_C", "generator.waste"), found)
        reactor = next(g for g in dataset["generators"] if g["buildingId"] == "Build_SynthReactor_C")
        self.assertEqual(reactor["kind"], "unsupported")
        dataset, found = self.altered("Build_SynthVent_C", mVariablePowerProductionConstant="10.000000")
        self.assertIn(("Build_SynthVent_C", "generator.geothermalRange"), found)
        dataset, found = self.altered("Build_SynthMiner_C", mOnlyAllowCertainResources="True")
        self.assertIn(("Build_SynthMiner_C", "extraction.resource"), found)
        self.assertNotIn("Build_SynthMiner_C", {row["buildingId"] for row in dataset["extraction"]})
        dataset, found = self.altered("Build_SynthPump_C", mAllowedResourceForms="(RF_SOLID)")
        self.assertIn(("Build_SynthPump_C", "extraction.resource"), found)


class ValidatorTests(unittest.TestCase):
    def setUp(self):
        self.dataset = normalize(groups(), GAME)[0]
        self.recipe = self.dataset["recipes"]["Recipe_SynthPlate_C"]

    def problems(self):
        self.dataset["datasetId"] = compute_id(self.dataset)
        return {problem["code"] for problem in validate(self.dataset)}

    def test_valid(self):
        self.assertEqual(self.problems(), set())

    def test_rejections(self):
        def missing_item(d, r):
            r["inputs"][0]["itemId"] = "Desc_Absent_C"

        def duplicate_item(d, r):
            r["inputs"].append(dict(r["inputs"][0]))

        def zero_amount(d, r):
            r["outputs"][0]["amount"] = 0

        def missing_building(d, r):
            del d["buildings"]["Build_SynthPress_C"]

        def wrong_unit(d, r):
            d["items"]["Desc_SynthMash_C"]["unit"] = "item"

        def fluid_sink(d, r):
            d["items"]["Desc_SynthMash_C"]["sink"] = {"kind": "allowed", "points": 1}

        def uncovered(d, r):
            d["coverage"].remove("transport")

        def malformed(d, r):
            del r["stations"]

        def wrong_grant(d, r):
            r["availability"] = {"kind": "grant", "schematicIds": ["Schematic_SynthMilestone_C"]}

        def missing_prerequisite(d, r):
            schematic = d["schematics"]["Schematic_SynthAltTwin_C"]
            schematic["prerequisites"] = {"kind": "all", "conditions": [completed("Schematic_Absent_C")]}

        def known_cost(d, r):
            row = {"classId": "Desc_SynthOre_C", "amount": 1}
            d["schematics"]["Schematic_SynthShop_C"]["unresolvedCosts"].append(row)

        def repeated_cost(d, r):
            row = {"classId": "Desc_SynthAbsent_C", "amount": 1}
            d["schematics"]["Schematic_SynthShop_C"]["unresolvedCosts"].append(row)

        def no_unresolved_field(d, r):
            del d["schematics"]["Schematic_SynthShop_C"]["unresolvedCosts"]

        def construction_twice(d, r):
            rows = d["buildings"]["Build_SynthMixer_C"]["construction"]
            rows.append(dict(rows[0]))

        def construction_count(d, r):
            d["buildings"]["Build_SynthMixer_C"]["construction"][0]["outputCount"] = 0

        def construction_free(d, r):
            d["buildings"]["Build_SynthMixer_C"]["construction"][0]["costs"] = []

        def extraction_building(d, r):
            d["extraction"][0]["clockOwner"] = "Build_Absent_C"

        def extraction_purity(d, r):
            d["extraction"][0]["purityMultiplier"] = None

        def extraction_twice(d, r):
            d["extraction"].append(dict(d["extraction"][0]))

        def generator_energy(d, r):
            row = next(g for g in d["generators"] if g["kind"] == "fuel")
            row["fuelModes"][0]["energyMjPerUnit"] = 1

        def transport_twice(d, r):
            d["transport"].append(dict(d["transport"][0]))

        def transport_capacity(d, r):
            d["transport"][0]["nominalItemsPerMinute"] = 0

        def segment_length(d, r):
            d["transport"][0]["segmentCosts"][0]["metersPerSegment"] = 0

        def segment_twice(d, r):
            rows = d["transport"][1]["segmentCosts"]
            rows.append(dict(rows[0]))

        def segment_free(d, r):
            d["transport"][0]["segmentCosts"][0]["costs"] = []

        def segment_double_count(d, r):
            row = d["buildings"]["Build_SynthMixer_C"]["construction"][0]
            d["buildings"]["Build_SynthBelt_C"]["construction"] = [row]

        def generator_twice(d, r):
            d["generators"].append(dict(d["generators"][0]))

        def missing_grant(d, r):
            d["schematics"]["Schematic_SynthAltTwin_C"]["grantsRecipes"].append("Recipe_Absent_C")

        def grant(d, r):
            r["availability"] = {"kind": "grant", "schematicIds": ["Schematic_Absent_C"]}

        for change, code in (
            (missing_item, "reference.item"),
            (duplicate_item, "recipe.duplicateItem"),
            (zero_amount, "number.range"),
            (missing_building, "reference.building"),
            (wrong_unit, "item.unit"),
            (fluid_sink, "item.sink"),
            (uncovered, "coverage.mismatch"),
            (malformed, "schema.shape"),
            (grant, "reference.schematic"),
            (wrong_grant, "availability.mismatch"),
            (missing_prerequisite, "reference.schematic"),
            (missing_grant, "reference.recipe"),
            (construction_twice, "construction.duplicate"),
            (construction_count, "construction.count"),
            (construction_free, "construction.costs"),
            (extraction_building, "reference.building"),
            (extraction_purity, "extraction.purity"),
            (extraction_twice, "extraction.duplicate"),
            (generator_energy, "generator.energy"),
            (generator_twice, "generator.duplicate"),
            (transport_twice, "transport.duplicate"),
            (transport_capacity, "number.range"),
            (segment_length, "number.range"),
            (segment_twice, "transport.duplicate"),
            (segment_free, "construction.costs"),
            (segment_double_count, "transport.doubleCount"),
            (known_cost, "schematic.resolvableCost"),
            (repeated_cost, "schematic.duplicateCost"),
            (no_unresolved_field, "schema.shape"),
        ):
            with self.subTest(change=change.__name__):
                self.setUp()
                change(self.dataset, self.recipe)
                self.assertIn(code, self.problems())

    def test_identity_and_version(self):
        self.recipe["cycleSeconds"] = 7
        self.assertEqual([p["code"] for p in validate(self.dataset)], ["dataset.id"])
        self.dataset["schemaVersion"] = 2
        self.assertEqual([p["code"] for p in validate(self.dataset)], ["schema.version"])

    def test_canonical_numbers(self):
        self.assertEqual(canonical_bytes({"b": 2.0, "a": [0.5, 1.321929]}), b'{"a":[0.5,1.321929],"b":2}')
        for value in (float("nan"), float("inf"), 1e-7, 2**60):
            with self.subTest(value=value), self.assertRaises(ValueError):
                canonical_bytes(value)


class CommandTests(unittest.TestCase):
    def test_loose_export_states_its_locale(self):
        with TemporaryDirectory() as directory:
            docs = Path(directory) / "Docs.json"
            docs.write_text(json.dumps(groups()), encoding="utf-16")
            script = Path(__file__).with_name("normalize.py")
            command = [sys.executable, str(script), "--docs", str(docs), "--game-version", "0.0.1", "--changelist", "5"]
            command += ["--output", directory]
            missing = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("--locale", missing.stderr)
            subprocess.run([*command, "--locale", "de-DE"], check=True, capture_output=True)
            named = json.loads((Path(directory) / "names.json").read_text(encoding="utf-8"))
            self.assertEqual(named["locale"], "de-DE")

    def test_install_discovery_and_repeat_output(self):
        with TemporaryDirectory() as directory:
            install = Path(directory) / "steamapps/common/Synthetic"
            binaries = install / "Engine/Binaries/Win64"
            docs = install / "CommunityResources/Docs/en-US.json"
            binaries.mkdir(parents=True)
            docs.parent.mkdir(parents=True)
            version = {"GameVersion": "0.0.1", "Changelist": 5}
            (binaries / "Synth-Win64-Shipping.version").write_text(json.dumps(version), encoding="utf-8")
            docs.write_text(json.dumps(groups()), encoding="utf-16")
            manifest = install.parent.parent / "appmanifest_526870.acf"
            text = '"AppState"\n{\n\t"StateFlags"\t\t"4"\n\t"buildid"\t\t"99"\n}\n'
            manifest.write_text(text, encoding="utf-8")
            expected = {"version": "0.0.1", "changelist": 5, "storefrontBuild": "99"}
            self.assertEqual(discover(install), (docs, expected))

            script = Path(__file__).with_name("normalize.py")
            results = []
            for seed in ("1", "2"):
                output = Path(directory) / seed
                command = [sys.executable, str(script), "--install", str(install), "--output", str(output)]
                subprocess.run(command, check=True, capture_output=True, env={"PYTHONHASHSEED": seed})
                results.append([(output / name).read_bytes() for name in ("dataset.json", "report.json")])
            self.assertEqual(*results)

            manifest.write_text(text.replace('"4"', '"1026"'), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "updating"):
                discover(install)


if __name__ == "__main__":
    unittest.main()
