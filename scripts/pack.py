"""Assemble an explicit, deterministic release manifest and ZIP."""
import hashlib
import pathlib
import sys
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
output = pathlib.Path(sys.argv[1]).resolve()
single = [".gitignore", "package.json", "package-lock.json", "README.md", "LICENSE", "NOTICE",
          "tsconfig.json", "vite.config.ts", "vitest.config.ts", "Gemini交付.md"]
dirs = ["core", "cli", "mcp", "web", "data", "docs", "scripts", "tests", "vendor", "verification", "dist"]
files = [root / name for name in single]
for name in dirs:
    files += [p for p in (root / name).rglob("*") if p.is_file() and p.name != ".DS_Store"
              and "__pycache__" not in p.parts and p.name != "final-zip-receipt.json"]
if output.exists():
    raise SystemExit("Choose a new archive path.")
names = sorted(p.relative_to(root).as_posix() for p in files)
manifest = "".join(hashlib.sha256((root / n).read_bytes()).hexdigest() + "  " + n + "\n" for n in names)
(root / "SHA256SUMS").write_text(manifest, encoding="utf-8")
with zipfile.ZipFile(output, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for name in sorted(names + ["SHA256SUMS"]):
        info = zipfile.ZipInfo(name, (2026, 12, 2, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        z.writestr(info, (root / name).read_bytes())
print(output.name, len(names)+1, output.stat().st_size, hashlib.sha256(output.read_bytes()).hexdigest())
