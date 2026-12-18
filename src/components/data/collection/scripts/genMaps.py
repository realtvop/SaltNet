"""Regenerate the area (map) list from the game's data tables.

Usage: python3 genMaps.py <A000> [<option folder> ...]

Reads map/*/Map.xml and mapTreasure/*/MapTreasure.xml from every folder given,
later folders replacing earlier ones as the game's option packs do, and writes
shared/core/map/maps.json (one area per line). Areas already in maps.json that
no folder contains are kept and listed, so an option pack can be added on its own.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

OUTPUT_PATH = Path(__file__).resolve().parents[5] / "shared" / "core" / "map" / "maps.json"

REWARD_TYPES = {
	"Character": "character",
	"MusicNew": "music",
	"MapTaskMusic": "task_music",
	"Challenge": "challenge",
	"NamePlate": "nameplate",
	"Frame": "frame",
	"Title": "title",
	"Icon": "icon",
	"Present": "present",
	"Gate": "gate",
	"Key": "key",
}

# Rewards whose `id` points at something SaltNet can show: a collection item or a song.
ITEM_REWARDS = {"character", "music", "task_music", "nameplate", "frame", "title", "icon"}


def text(root: ET.Element, xpath: str, default: str = "") -> str:
	node = root.find(xpath)
	return node.text.strip() if node is not None and node.text else default


def number(root: ET.Element, xpath: str) -> int:
	value = text(root, xpath, "0")
	try:
		return int(value)
	except ValueError as error:
		raise ValueError(f"{xpath} is not a number: {value!r}") from error


def load_treasure(xml_path: Path) -> tuple[int, dict]:
	root = ET.parse(xml_path).getroot()
	treasure_id = number(root, "name/id")
	kind = text(root, "TreasureType")
	reward_type = REWARD_TYPES.get(kind)
	if reward_type is None:
		raise ValueError(f"Unknown TreasureType {kind!r} in {xml_path}")

	reward: dict = {"type": reward_type, "name": text(root, "name/str")}
	if reward_type in ITEM_REWARDS:
		reward["id"] = number(root, "itemID")
	elif reward_type == "challenge":
		# A challenge ID is its song's ID followed by one digit.
		reward["id"] = number(root, "Challenge/id") // 10
	return treasure_id, reward


def load_map(xml_path: Path, treasures: dict[int, dict]) -> dict:
	root = ET.parse(xml_path).getroot()
	map_id = number(root, "name/id")
	rewards = []
	for entry in root.iterfind("TreasureExDatas/MapTreasureExData"):
		treasure_id = number(entry, "TreasureId/id")
		reward = treasures.get(treasure_id)
		if reward is None:
			raise ValueError(f"Area {map_id} references missing treasure {treasure_id}")
		rewards.append({"distance": number(entry, "Distance"), **reward})
	rewards.sort(key=lambda reward: reward["distance"])
	return {
		"id": map_id,
		"name": text(root, "name/str"),
		"islandId": number(root, "IslandId/id"),
		"isCollabo": text(root, "IsCollabo").lower() == "true",
		"isInfinity": text(root, "IsInfinity").lower() == "true",
		"rewards": rewards,
	}


def main() -> None:
	if len(sys.argv) < 2:
		print(__doc__.strip(), file=sys.stderr)
		sys.exit(1)
	folders = [Path(arg) for arg in sys.argv[1:]]
	for folder in folders:
		if not (folder / "map").is_dir():
			raise SystemExit(f"{folder} has no map folder")

	treasures: dict[int, dict] = {}
	for folder in folders:
		for xml_path in sorted(folder.glob("mapTreasure/*/MapTreasure.xml")):
			treasure_id, reward = load_treasure(xml_path)
			treasures[treasure_id] = reward

	areas: dict[int, dict] = {}
	for folder in folders:
		for xml_path in sorted(folder.glob("map/*/Map.xml")):
			area = load_map(xml_path, treasures)
			areas[area["id"]] = area

	kept = []
	if OUTPUT_PATH.exists():
		for area in json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))["maps"]:
			if area["id"] not in areas:
				areas[area["id"]] = area
				kept.append(area["id"])

	lines = [json.dumps(areas[area_id], ensure_ascii=False, separators=(",", ":")) for area_id in sorted(areas)]
	OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
	OUTPUT_PATH.write_text('{"maps":[\n' + ",\n".join(lines) + "\n]}\n", encoding="utf-8")
	print(f"Wrote {len(areas)} areas to {OUTPUT_PATH}")
	if kept:
		print(f"Kept {len(kept)} areas missing from the input: {', '.join(map(str, kept))}")


if __name__ == "__main__":
	main()
