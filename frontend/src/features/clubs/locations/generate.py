"""Build a compact, editable ISO table from Debian iso-codes' UTF-8 JSON files."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("upstream", type=Path, help="directory containing iso_3166-1.json and iso_3166-2.json")
source = parser.parse_args().upstream
countries = json.loads((source / "iso_3166-1.json").read_text(encoding="utf-8"))["3166-1"]
regions = json.loads((source / "iso_3166-2.json").read_text(encoding="utf-8"))["3166-2"]

by_country = {country["alpha_2"]: [] for country in countries}
for region in regions:
    alpha_2 = region["code"].split("-", 1)[0]
    if alpha_2 in by_country and not region.get("parent"):
        by_country[alpha_2].append([region["code"], region["name"]])

entries = [
    [country["alpha_2"], country.get("common_name", country["name"]), sorted(by_country[country["alpha_2"]])]
    for country in sorted(countries, key=lambda country: country["alpha_2"])
]
target = Path(__file__).with_name("iso3166.json")
target.write_text("[\n" + ",\n".join(json.dumps(entry, ensure_ascii=False, separators=(",", ":")) for entry in entries) + "\n]\n", encoding="utf-8")
