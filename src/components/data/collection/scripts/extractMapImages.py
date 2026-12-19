"""
从 A000 解出地图区域的横幅图（游戏里选择区域时显示的 UI_Island）。

用法：python3 extractMapImages.py <A000> <输出目录>
需要 UnityPy（pip install UnityPy）。

读取 AssetBundleImages/map/sprite/bg/<区域 ID>/ui_island.ab，写成 <输出目录>/<6 位区域 ID>.png。
没有这张图的区域，游戏用 999999 的图代替。那张是写着文件名的占位图，不导出，这些区域就没有图。
"""

import sys
from pathlib import Path

import UnityPy


def extract(bundle: Path, out: Path) -> bool:
	env = UnityPy.load(str(bundle))
	for obj in env.objects:
		if obj.type.name != "Sprite":
			continue
		sprite = obj.read()
		if sprite.m_Name.lower() != "ui_island":
			continue
		sprite.image.save(out)
		return True
	return False


def main() -> None:
	if len(sys.argv) != 3:
		print(__doc__.strip())
		sys.exit(1)
	root = Path(sys.argv[1]) / "AssetBundleImages" / "map" / "sprite" / "bg"
	out_dir = Path(sys.argv[2])
	out_dir.mkdir(parents=True, exist_ok=True)

	written = 0
	for area in sorted(root.iterdir()):
		bundle = area / "ui_island.ab"
		if not area.name.isdigit() or area.name == "999999" or not bundle.is_file():
			continue
		if extract(bundle, out_dir / f"{int(area.name):06d}.png"):
			written += 1
		else:
			print(f"{area.name}: 没有 UI_Island", file=sys.stderr)
	print(f"写出 {written} 张图到 {out_dir}")


if __name__ == "__main__":
	main()
