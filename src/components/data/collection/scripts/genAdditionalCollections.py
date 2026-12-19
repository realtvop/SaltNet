"""Regenerate the travel companion list from the game's data tables.

Usage: python3 genAdditionalCollections.py <path to StreamingAssets/A000>

Reads every A000/chara/chara*/Chara.xml, skips disabled characters, and writes
shared/core/collection/additionalCollections.json (one character per line).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

OUTPUT_PATH = (
	Path(__file__).resolve().parents[5] / "shared" / "core" / "collection" / "additionalCollections.json"
)


def load_character(xml_path: Path) -> dict | None:
	tree = ET.parse(xml_path)
	root = tree.getroot()

	def require_text(xpath: str) -> str:
		node = root.find(xpath)
		if node is None or node.text is None:
			raise ValueError(f"Missing {xpath} in {xml_path}")
		return node.text.strip()

	if (root.findtext("disable") or "").strip().lower() == "true":
		return None

	char_id = int(require_text("name/id"))
	name = require_text("name/str")
	genre = require_text("genre/str")
	update_raw = root.findtext("netOpenName/id") or "0"
	try:
		update_time = int(update_raw)
	except ValueError:
		update_time = 0

	return {
		"id": char_id,
		"name": name,
		"genre": genre,
		"updateTime": update_time,
	}


def dump(value) -> str:
	return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def main() -> None:
	if len(sys.argv) != 2:
		sys.exit("usage: genAdditionalCollections.py <path to StreamingAssets/A000>")

	chara_dir = Path(sys.argv[1]) / "chara"
	xml_files = sorted(chara_dir.glob("chara*/Chara.xml"))
	if not xml_files:
		sys.exit(f"no chara*/Chara.xml under {chara_dir}")

	characters = [c for c in (load_character(path) for path in xml_files) if c is not None]
	characters.sort(key=lambda item: item["id"])
	genres = list(dict.fromkeys(character["genre"] for character in characters))

	lines = ",\n".join(f"        {dump(character)}" for character in characters)
	output = (
		'{\n    "characters":[\n'
		f"{lines}\n"
		"    ],\n"
		'    "genres": {\n'
		f'        "characters":{dump(genres)}\n'
		"    }\n"
		"}\n"
	)
	OUTPUT_PATH.write_text(output, encoding="utf-8")
	print(f"wrote {len(characters)} characters in {len(genres)} genres to {OUTPUT_PATH}")


if __name__ == "__main__":
	main()
