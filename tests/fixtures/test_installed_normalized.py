import os
from pathlib import Path
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "extract-game-data"))
from dataset import canonical_bytes, validate
from inspect_docs import read_groups
from normalize import discover, normalize
from progression import schematic_states, unlock_states


DOCS = os.environ.get("FICSITOPS_DOCS")
GAME = {"version": "1.2.5.3", "changelist": 588266, "storefrontBuild": "27395895"}
DATASET_ID = "sha256:5bd1ba640f900827e6e2767bf671bba7a04c0a137fed92124f2a1977baf6ab7e"
RAW_AMOUNT = re.compile(r"\.([A-Za-z0-9_]+_C)'\",Amount=(\d+)\)")


@unittest.skipUnless(DOCS, "Set FICSITOPS_DOCS to the local 1.2.5.3 export")
class InstalledNormalizedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.groups, _ = read_groups(Path(DOCS))
        cls.dataset, cls.report = normalize(cls.groups, GAME)

    def rates(self, name, side):
        recipe = self.dataset["recipes"][f"Recipe_{name}_C"]
        self.assertEqual(len(recipe["stations"]), len({str(s) for s in recipe["stations"]}))
        cycles = 60 / recipe["cycleSeconds"]
        return {row["itemId"]: row["amount"] * cycles for row in recipe[side]}

    def test_baseline_identity(self):
        self.assertEqual(discover(Path(DOCS).parents[2])[1], GAME)
        self.assertEqual(self.dataset["datasetId"], DATASET_ID)
        self.assertEqual(
            self.report["counts"],
            {
                "items": 195,
                "recipes": 291,
                "buildings": 40,
                "extraction": 35,
                "generators": 6,
                "schematics": 574,
                "transport": 16,
            },
        )

    def test_valid_and_nothing_excluded(self):
        self.assertEqual(validate(self.dataset), [])
        self.assertEqual([d for d in self.report["diagnostics"] if d["action"] == "excluded"], [])

    def test_unresolved_costs(self):
        coupon, drive = "Desc_ResourceSinkCoupon_C", "Desc_HardDrive_C"
        found = {}
        for key, schematic in self.dataset["schematics"].items():
            for cost in schematic["unresolvedCosts"]:
                found.setdefault(cost["classId"], {})[key] = cost["amount"]
        self.assertEqual({item: len(rows) for item, rows in found.items()}, {coupon: 175, drive: 5})
        self.assertEqual(sum(amount is None for amount in found[coupon].values()), 1)
        names = ("CompactedCoal", "TurboFuel", "RocketFuel", "IonizedFuel")
        research = {f"Research_Sulfur_{name}_C": 1 for name in names}
        self.assertEqual(found[drive], {**research, "Research_HardDrive_0_C": 1})

    def test_conditional_grants_do_not_affect_planning(self):
        conditional = {d["record"] for d in self.report["diagnostics"] if d["code"] == "schematic.conditionalGrant"}
        self.assertEqual(len(conditional), 53)
        for key, schematic in self.dataset["schematics"].items():
            self.assertFalse(conditional & set(schematic["grantsSchematics"]), key)
        for key in conditional:
            self.assertEqual(self.dataset["schematics"][key]["grantsRecipes"], [], key)

    def test_every_grant_against_raw_export(self):
        raw = {}
        for group in self.groups:
            for entry in group["Classes"]:
                if "FGSchematic'" in group["NativeClass"]:
                    text = "".join(unlock.get("mRecipes", "") for unlock in entry["mUnlocks"])
                    for recipe in re.findall(r"\.(Recipe_\w+_C)'", text):
                        raw.setdefault(recipe, set()).add(entry["ClassName"])
        always = set()
        for key, recipe in self.dataset["recipes"].items():
            if recipe["availability"]["kind"] == "always":
                always.add(key)
                self.assertEqual(raw[key], {"Schematic_StartingRecipes_C"})
            else:
                self.assertEqual(set(recipe["availability"]["schematicIds"]), raw[key], key)
        self.assertEqual(always, {"Recipe_IngotIron_C", "Recipe_IronPlate_C", "Recipe_IronRod_C"})
        for building in self.dataset["buildings"].values():
            self.assertEqual(building["availability"]["kind"], "grant")

    def test_alternates(self):
        alternates = [r for r in self.dataset["recipes"].values() if r["variant"] == "alternate"]
        self.assertEqual(len(alternates), 106)
        self.assertNotIn("unknown", {r["variant"] for r in self.dataset["recipes"].values()})
        for schematic in self.dataset["schematics"].values():
            if schematic["kind"] == "hardDriveAlternate":
                self.assertNotIn("unknown", str(schematic["prerequisites"]))

    def test_eligible_alternate_stays_locked(self):
        heavy = "Schematic_Alternate_TurboHeavyFuel_C"
        recipes = self.dataset["schematics"][heavy]["grantsRecipes"]
        self.assertEqual(len(recipes), 3)
        done = ["Schematic_5-1_C", "Research_Sulfur_CompactedCoal_C"]
        self.assertEqual(schematic_states(self.dataset, done[:1])[heavy], "blocked")
        self.assertEqual(schematic_states(self.dataset, done)[heavy], "eligible")
        self.assertEqual({unlock_states(self.dataset, done)[r] for r in recipes}, {"locked"})
        self.assertEqual({unlock_states(self.dataset, [*done, heavy])[r] for r in recipes}, {"unlocked"})

    def test_every_recipe_against_raw_export(self):
        entries = {entry["ClassName"]: entry for group in self.groups for entry in group["Classes"]}
        for key, recipe in self.dataset["recipes"].items():
            raw = entries[key]
            self.assertEqual(recipe["cycleSeconds"], float(raw["mManufactoringDuration"]))
            for side, field in (("inputs", "mIngredients"), ("outputs", "mProduct")):
                found = RAW_AMOUNT.findall(raw[field])
                self.assertEqual(len(found), raw[field].count("ItemClass="), key)
                expected = {
                    item: int(amount) / (1 if entries[item]["mForm"] == "RF_SOLID" else 1000) for item, amount in found
                }
                self.assertEqual({r["itemId"]: r["amount"] for r in recipe[side]}, expected, key)

    def test_construction_costs(self):
        buildings = self.dataset["buildings"]
        for key, building in buildings.items():
            expected = [] if building["roles"] == ["logistics"] else [1]
            self.assertEqual([row["outputCount"] for row in building["construction"]], expected, key)
        costs = {c["itemId"]: c["amount"] for c in buildings["Build_ConstructorMk1_C"]["construction"][0]["costs"]}
        self.assertEqual(costs, {"Desc_Cable_C": 8, "Desc_IronPlateReinforced_C": 2})

    def test_transport_capacity(self):
        rates = {
            r["buildingId"]: r.get("nominalItemsPerMinute", r.get("nominalM3PerMinute"))
            for r in self.dataset["transport"]
        }
        expected = {"Build_Pipeline_C": 300, "Build_Pipeline_NoIndicator_C": 300}
        expected |= {"Build_PipelineMK2_C": 600, "Build_PipelineMK2_NoIndicator_C": 600}
        for tier, rate in enumerate((60, 120, 270, 480, 780, 1200), 1):
            expected |= {f"Build_ConveyorBeltMk{tier}_C": rate, f"Build_ConveyorLiftMk{tier}_C": rate}
        self.assertEqual(rates, expected)

    def test_segment_costs(self):
        rows = {row["buildingId"]: row for row in self.dataset["transport"]}
        for key, row in rows.items():
            expected = [4] if row["kind"] == "pipe" else [2]
            self.assertEqual([segment["metersPerSegment"] for segment in row["segmentCosts"]], expected, key)
        self.assertEqual(
            rows["Build_Pipeline_C"]["segmentCosts"][0]["costs"], [{"itemId": "Desc_CopperSheet_C", "amount": 1}]
        )
        plates = {kind: rows[f"Build_Conveyor{kind}Mk1_C"]["segmentCosts"][0]["costs"] for kind in ("Belt", "Lift")}
        self.assertEqual(plates["Belt"], [{"itemId": "Desc_IronPlate_C", "amount": 1}])
        self.assertEqual(plates["Lift"], [{"itemId": "Desc_IronPlate_C", "amount": 2}])

    def test_extraction_rates(self):
        rates, resources = {}, {}
        for row in self.dataset["extraction"]:
            rates.setdefault(row["buildingId"], set()).add(60 * row["outputPerCycle"] / row["cycleSeconds"])
            resources.setdefault(row["buildingId"], set()).add(row["itemId"])
        self.assertEqual(
            rates,
            {
                "Build_MinerMk1_C": {60},
                "Build_MinerMk2_C": {120},
                "Build_MinerMk3_C": {240},
                "Build_OilPump_C": {120},
                "Build_WaterPump_C": {120},
                "Build_FrackingExtractor_C": {60},
            },
        )
        self.assertEqual(len(resources["Build_MinerMk1_C"]), 10)
        self.assertEqual(
            resources["Build_FrackingExtractor_C"], {"Desc_LiquidOil_C", "Desc_NitrogenGas_C", "Desc_Water_C"}
        )
        self.assertEqual(self.dataset["buildings"]["Build_FrackingSmasher_C"]["activePower"]["baseMw"], 150)

    def test_generators(self):
        rows = {row["buildingId"]: row for row in self.dataset["generators"]}
        nuclear = rows["Build_GeneratorNuclear_C"]
        modes = {mode["fuelItemId"]: mode for mode in nuclear["fuelModes"]}
        uranium = modes["Desc_NuclearFuelRod_C"]
        burn = 60 * nuclear["basePowerMw"] / uranium["energyMjPerUnit"]
        self.assertEqual((nuclear["basePowerMw"], burn), (2500, 0.2))
        self.assertEqual(uranium["supplementalPerMinuteAtBase"], [{"itemId": "Desc_Water_C", "amount": 240}])
        self.assertEqual(burn * uranium["outputsPerFuelUnit"][0]["amount"], 10)
        self.assertEqual(modes["Desc_FicsoniumFuelRod_C"]["outputsPerFuelUnit"], [])
        coal = rows["Build_GeneratorCoal_C"]
        self.assertEqual({m["supplementalPerMinuteAtBase"][0]["amount"] for m in coal["fuelModes"]}, {45})
        dispatch = {key: row["dispatch"] for key, row in rows.items() if row["kind"] == "fuel"}
        self.assertEqual(
            [k for k, v in dispatch.items() if v == "demandLimited"], ["Build_GeneratorBiomass_Automated_C"]
        )
        self.assertEqual(
            rows["Build_GeneratorGeoThermal_C"]["baseRangesMw"],
            {"impure": {"min": 50, "max": 150}, "normal": {"min": 100, "max": 300}, "pure": {"min": 200, "max": 600}},
        )
        boost = rows["Build_AlienPowerBuilding_C"]
        self.assertEqual([mode["gridBoostRatio"] for mode in boost["modes"]], [0.1, 0.3])
        self.assertEqual(boost["modes"][1]["consumedPerMinute"][0]["amount"], 5)

    def test_iron_plate(self):
        self.assertEqual(self.rates("IronPlate", "inputs"), {"Desc_IronIngot_C": 30})
        self.assertEqual(self.rates("IronPlate", "outputs"), {"Desc_IronPlate_C": 20})
        constructor = self.dataset["buildings"]["Build_ConstructorMk1_C"]
        self.assertEqual(constructor["amplification"]["slots"], 1)
        self.assertEqual(constructor["activePower"], {"kind": "fixed", "baseMw": 4, "clockExponent": 1.321929})

    def test_aluminum_recycling(self):
        alumina_in, alumina_out = self.rates("AluminaSolution", "inputs"), self.rates("AluminaSolution", "outputs")
        scrap_in, scrap_out = self.rates("AluminumScrap", "inputs"), self.rates("AluminumScrap", "outputs")
        self.assertEqual(alumina_out, {"Desc_AluminaSolution_C": 120, "Desc_Silica_C": 50})
        self.assertEqual(scrap_out, {"Desc_AluminumScrap_C": 360, "Desc_Water_C": 120})
        scale = alumina_out["Desc_AluminaSolution_C"] / scrap_in["Desc_AluminaSolution_C"]
        self.assertEqual(scale, 0.5)
        self.assertEqual(alumina_in["Desc_Water_C"] - scale * scrap_out["Desc_Water_C"], 120)
        self.assertEqual(alumina_in["Desc_OreBauxite_C"], 120)
        self.assertEqual(scale * scrap_in["Desc_Coal_C"], 60)
        self.assertEqual(scale * scrap_out["Desc_AluminumScrap_C"], 180)

    def test_dark_matter_crystal(self):
        self.assertEqual(self.rates("DarkMatter", "inputs"), {"Desc_Diamond_C": 30, "Desc_DarkEnergy_C": 150})
        self.assertEqual(self.rates("DarkMatter", "outputs"), {"Desc_DarkMatter_C": 30})
        self.assertEqual(self.dataset["items"]["Desc_DarkEnergy_C"]["form"], "gas")
        power = self.dataset["recipes"]["Recipe_DarkMatter_C"]["variablePower"]
        self.assertEqual(power, {"constantMw": 500, "spanMw": 1000})
        accelerator = self.dataset["buildings"]["Build_HadronCollider_C"]["activePower"]
        self.assertEqual((accelerator["kind"], accelerator["profile"]), ("recipeVariable", "linearRamp"))

    def test_all_locales_share_identity(self):
        paths = sorted(Path(DOCS).parent.glob("*.json"))
        self.assertGreater(len(paths), 1)
        for path in paths:
            with self.subTest(locale=path.stem):
                dataset, _ = normalize(read_groups(path)[0], GAME)
                self.assertEqual(canonical_bytes(dataset), canonical_bytes(self.dataset))


if __name__ == "__main__":
    unittest.main()
