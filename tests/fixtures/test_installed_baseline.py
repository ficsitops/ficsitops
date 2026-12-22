import os
from pathlib import Path
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "extract-game-data"))
from inspect_docs import read_groups


DOCS = os.environ.get("FICSITOPS_DOCS")
ITEM_AMOUNT = re.compile(r'\.([A-Za-z0-9_]+)_C\'",Amount=(\d+)\)')


@unittest.skipUnless(DOCS, "Set FICSITOPS_DOCS to the local 1.2.5.3 export")
class InstalledBaselineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        groups, _ = read_groups(Path(DOCS))
        cls.entries = {entry["ClassName"]: entry for group in groups for entry in group["Classes"]}

    def recipe_rates(self, name, field):
        recipe = self.entries[f"Recipe_{name}_C"]
        tuples = ITEM_AMOUNT.findall(recipe[field])
        self.assertEqual(len(tuples), recipe[field].count("ItemClass="))
        rates = {}
        for key, amount in tuples:
            form = self.entries[f"{key}_C"]["mForm"]
            self.assertIn(form, {"RF_SOLID", "RF_LIQUID", "RF_GAS"})
            scale = 1 if form == "RF_SOLID" else 1000
            rate = (int(amount) / scale) * (60 / float(recipe["mManufactoringDuration"]))
            rates[key] = rates.get(key, 0) + rate
        return rates

    def test_early_iron_plate(self):
        self.assertEqual(self.recipe_rates("IronPlate", "mIngredients"), {"Desc_IronIngot": 30})
        self.assertEqual(self.recipe_rates("IronPlate", "mProduct"), {"Desc_IronPlate": 20})
        constructor = self.entries["Build_ConstructorMk1_C"]
        self.assertEqual(int(constructor["mProductionShardSlotSize"]), 1)
        self.assertEqual(float(constructor["mManufacturingSpeed"]), 1)
        self.assertAlmostEqual(4 * 0.5 ** float(constructor["mPowerConsumptionExponent"]), 1.6, places=5)

    def test_mid_game_aluminum_recycling(self):
        alumina_in = self.recipe_rates("AluminaSolution", "mIngredients")
        alumina_out = self.recipe_rates("AluminaSolution", "mProduct")
        scrap_in = self.recipe_rates("AluminumScrap", "mIngredients")
        scrap_out = self.recipe_rates("AluminumScrap", "mProduct")
        self.assertEqual(alumina_in, {"Desc_OreBauxite": 120, "Desc_Water": 180})
        self.assertEqual(alumina_out, {"Desc_AluminaSolution": 120, "Desc_Silica": 50})
        self.assertEqual(scrap_in, {"Desc_AluminaSolution": 240, "Desc_Coal": 120})
        self.assertEqual(scrap_out, {"Desc_AluminumScrap": 360, "Desc_Water": 120})
        scrap_equivalents = alumina_out["Desc_AluminaSolution"] / scrap_in["Desc_AluminaSolution"]
        self.assertEqual(scrap_equivalents * scrap_out["Desc_AluminumScrap"], 180)
        self.assertEqual(alumina_in["Desc_Water"] - scrap_equivalents * scrap_out["Desc_Water"], 120)

    def test_late_game_variable_draw(self):
        self.assertEqual(
            self.recipe_rates("DarkMatter", "mIngredients"), {"Desc_Diamond": 30, "Desc_DarkEnergy": 150}
        )
        self.assertEqual(self.recipe_rates("DarkMatter", "mProduct"), {"Desc_DarkMatter": 30})
        recipe = self.entries["Recipe_DarkMatter_C"]
        minimum = float(recipe["mVariablePowerConsumptionConstant"])
        span = float(recipe["mVariablePowerConsumptionFactor"])
        self.assertEqual((minimum, minimum + span, minimum + span / 2), (500, 1500, 1000))

    def test_late_game_nuclear_generation(self):
        plant = self.entries["Build_GeneratorNuclear_C"]
        fuel = self.entries["Desc_NuclearFuelRod_C"]
        mode = next(mode for mode in plant["mFuel"] if mode["mFuelClass"] == "Desc_NuclearFuelRod_C")
        self.assertEqual(mode["mSupplementalResourceClass"], "Desc_Water_C")
        self.assertEqual(mode["mByproduct"], "Desc_NuclearWaste_C")
        self.assertEqual(int(mode["mByproductAmount"]), int(fuel["mAmountOfWaste"]))
        power = float(plant["mPowerProduction"])
        fuel_rate = 60 * power / float(fuel["mEnergyValue"])
        water_rate = 60 * power * float(plant["mSupplementalToPowerRatio"]) / 1000
        self.assertEqual((power, fuel_rate, water_rate), (2500, 0.2, 240))
        self.assertEqual(fuel_rate * int(mode["mByproductAmount"]), 10)


if __name__ == "__main__":
    unittest.main()
