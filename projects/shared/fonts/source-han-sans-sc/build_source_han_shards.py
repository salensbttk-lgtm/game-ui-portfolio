"""Split Adobe Source Han Sans SC 2.005R into reusable WOFF2 font files.

Use SourceHanSansSC-VF.otf.woff2 and LICENSE.txt from the upstream 2.005R
tag. Priority text keeps existing portfolio pages in the first download.
"""

import argparse
import shutil
from concurrent.futures import ProcessPoolExecutor
from itertools import groupby
from pathlib import Path
from tempfile import TemporaryDirectory

from fontTools import subset
from fontTools.ttLib import TTFont


FAMILY = "Portfolio Han Sans SC"
FAMILY_CSS = f'"{FAMILY}", "PingFang SC", sans-serif'


def unicode_variations(font):
    return {
        (selector, codepoint)
        for table in font["cmap"].tables
        if table.format == 14
        for selector, mappings in table.uvsDict.items()
        for codepoint, _ in mappings
    }


def priority_codepoints(paths):
    priority = {*range(0x20, 0x100), *range(0x2000, 0x2070), *range(0x3000, 0x3040)}
    for path in paths:
        priority.update(map(ord, path.read_text(encoding="utf-8")))
    return priority


def common_han_codepoints():
    common = set()
    for row in range(0xB0, 0xD8):
        for cell in range(0xA1, 0xFF):
            try:
                common.add(ord(bytes((row, cell)).decode("gb2312")))
            except UnicodeDecodeError:
                continue
    return common


def make_partitions(codepoints, priority):
    core = codepoints & priority
    remaining = codepoints - core
    common = remaining & common_han_codepoints()
    yield "core", sorted(core)
    for prefix, characters, size in (
        ("common", common, 512),
        ("han", remaining - common, 896),
    ):
        characters = sorted(characters)
        for offset in range(0, len(characters), size):
            yield f"{prefix}-{offset // size + 1:02}", characters[offset : offset + size]


def rename_font(font):
    instance_names = {
        instance.postscriptNameID
        for instance in font["fvar"].instances
        if instance.postscriptNameID != 0xFFFF
    }
    font_name_ids = {1, 3, 4, 6, 16, 18, 20, 21, 25} | instance_names
    for record in font["name"].names:
        if record.nameID not in font_name_ids:
            continue
        name = (
            record.toUnicode()
            .replace("Source Han Sans", "Portfolio Han Sans")
            .replace("SourceHanSans", "PortfolioHanSans")
            .replace("思源黑体", "作品集黑体")
            .replace("思源黑體", "作品集黑體")
        )
        record.string = name.encode(record.getEncoding())


def write_font(args):
    source_path, target_path, codepoints, axes = args
    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.name_legacy = True
    options.retain_all_variation_sequences = True
    with TTFont(source_path, lazy=True, recalcTimestamp=False) as font:
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=codepoints)
        subsetter.subset(font)
        rename_font(font)
        font.flavor = "woff2"
        font.save(target_path)

    with TTFont(target_path, lazy=True) as font:
        actual = set(font.getBestCmap())
        if actual != set(codepoints):
            raise ValueError(f"{target_path.name} has a different character map")
        if font_axes(font) != axes:
            raise ValueError(f"{target_path.name} changed the variable font axes")
        return actual, unicode_variations(font)


def font_axes(font):
    return [(axis.axisTag, axis.minValue, axis.maxValue) for axis in font["fvar"].axes]


def css_ranges(codepoints):
    groups = groupby(enumerate(codepoints), key=lambda pair: pair[1] - pair[0])
    for _, group in groups:
        points = [point for _, point in group]
        first, last = points[0], points[-1]
        yield f"U+{first:X}" if first == last else f"U+{first:X}-{last:X}"


def font_rule(name, codepoints, weight_range):
    return (
        "@font-face {\n"
        f'  font-family: "{FAMILY}";\n'
        f'  src: url("./{name}.woff2") format("woff2");\n'
        f"  font-weight: {weight_range};\n"
        "  font-style: normal;\n"
        "  font-display: swap;\n"
        "  unicode-range: " + ",".join(css_ranges(codepoints)) + ";\n"
        "}\n"
    )


def build(font_path, license_path, output, priority_paths):
    priority = priority_codepoints(priority_paths)
    output.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(prefix="source-han-sfnt-") as scratch:
        decompressed = Path(scratch) / "source-han.otf"
        with TTFont(font_path, lazy=True, recalcTimestamp=False) as font:
            codepoints = set(font.getBestCmap())
            variations = unicode_variations(font)
            axes = font_axes(font)
            if not codepoints or axes != [("wght", 250.0, 900.0)]:
                raise ValueError("Expected the complete Source Han Sans SC variable font")
            font.flavor = None
            font.save(decompressed)

        parts = list(make_partitions(codepoints, priority))
        tasks = [(decompressed, output / f"{name}.woff2", points, axes) for name, points in parts]
        output_points = set()
        output_variations = set()
        selectors_by_part = {}
        with ProcessPoolExecutor(max_workers=2) as workers:
            for index, (part_points, part_variations) in enumerate(workers.map(write_font, tasks), 1):
                if output_points & part_points:
                    raise ValueError("Font shards contain overlapping codepoints")
                output_points.update(part_points)
                output_variations.update(part_variations)
                selectors_by_part[parts[index - 1][0]] = {selector for selector, _ in part_variations}
                if index == 1 or index % 10 == 0 or index == len(parts):
                    print(f"Verified {index}/{len(parts)} font shards", flush=True)

        if output_points != codepoints or output_variations != variations:
            missing_variations = variations - output_variations
            raise ValueError(f"Font shards changed Unicode coverage or variation sequences: {missing_variations}")

    rules = (
        font_rule(name, sorted(set(points) | selectors_by_part[name]), "250 900")
        for name, points in parts
    )
    stylesheet = (
        "/* Built from Adobe Source Han Sans SC 2.005R. See OFL.txt. */\n"
        f":root {{ --portfolio-chinese-font: {FAMILY_CSS}; }}\n\n"
        + "\n".join(rules)
    )
    (output / "font.css").write_text(stylesheet, encoding="utf-8")
    shutil.copyfile(license_path, output / "OFL.txt")
    print(
        f"{len(parts)} shards cover all {len(codepoints)} codepoints and "
        f"{len(variations)} Unicode variation sequences.",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font", type=Path, required=True)
    parser.add_argument("--license", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--priority", type=Path, nargs="*", default=[])
    args = parser.parse_args()
    build(args.font, args.license, args.output, args.priority)
