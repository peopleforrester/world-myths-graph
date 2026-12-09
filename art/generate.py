# ABOUTME: Generates the explorer's artwork from art/prompts.yaml through the fleet's Gemini image tool.
# ABOUTME: The Greek roundel is made first and conditions every later image, so the set shares one style.
"""Generate the splash and one roundel per pantheon into web/public/art/.

An image that already exists is kept, so a rerun only fills gaps. Each image is tried three
times; the run then names every image still missing and exits non-zero.
"""

from __future__ import annotations

import importlib.util
import sys
import time
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "art"
TOOL = Path.home() / ".claude" / "skills" / "image-gen" / "gemini_image.py"
MODEL = "gemini-3-pro-image"


def load_tool():
    spec = importlib.util.spec_from_file_location("gemini_image", TOOL)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load the image tool at {TOOL}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main() -> int:
    p = yaml.safe_load((ROOT / "art" / "prompts.yaml").read_text())
    tool = load_tool()
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [("greek", p["pantheons"]["greek"], None)]
    jobs += [(k, v, "greek") for k, v in p["pantheons"].items() if k != "greek"]
    jobs.append(("splash", {"subject": p["splash"], "living": False}, "greek"))
    only = sys.argv[1:]
    if only:
        jobs = [j for j in jobs if j[0] in only]
    failed: list[str] = []
    start = time.monotonic()
    for i, (key, spec, ref) in enumerate(jobs, 1):
        out = OUT / f"{key}.webp"
        if out.exists():
            print(f"[{i}/{len(jobs)}] {key}: kept", flush=True)
            continue
        parts = [spec["subject"] + ".", p["style"]]
        if key != "splash":
            parts.append(p["roundel"])
        if spec.get("living"):
            parts.append(p["respectful"])
        if ref:
            parts.append("Match the painting style, linework and palette of the reference image.")
        refs = [str(OUT / f"{ref}.webp")] if ref else None
        aspect = "16:9" if key == "splash" else "1:1"
        for attempt in range(1, 4):
            try:
                tool.generate_image(" ".join(parts), str(out), MODEL, refs=refs, aspect=aspect)
                break
            except Exception as e:  # noqa: BLE001 - retried, then named in the failure list
                print(f"[{i}/{len(jobs)}] {key}: attempt {attempt} failed: {e}", flush=True)
                time.sleep(5 * attempt)
        if not out.exists():
            failed.append(key)
            continue
        elapsed = time.monotonic() - start
        left = elapsed / i * (len(jobs) - i)
        print(f"[{i}/{len(jobs)}] {key}: done ({elapsed:.0f}s, about {left:.0f}s left)", flush=True)
    if failed:
        print(f"FAILED: {len(failed)} images: {', '.join(failed)}", flush=True)
        return 1
    print(f"all {len(jobs)} images present", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
