"""Freeze integrity-checked npm distributions for offline macOS ARM64 and Linux x64 builds."""
import base64
import concurrent.futures
import hashlib
import json
import pathlib
import urllib.request

root = pathlib.Path(__file__).resolve().parents[1]
vendor = root / "vendor"
vendor.mkdir(exist_ok=True)
packages = json.loads((root / "package-lock.json").read_text())["packages"]

def freeze(pair):
    name, pkg = pair
    if not name or "resolved" not in pkg:
        return None
    oses, cpus = pkg.get("os", []), pkg.get("cpu", [])
    if oses or cpus:
        supported = any((not oses or os in oses) and (not cpus or cpu in cpus)
                        for os, cpu in [("darwin", "arm64"), ("linux", "x64")])
        if not supported:
            return None
    url = pkg["resolved"]
    if not url.startswith("https://registry.npmjs.org/"):
        raise ValueError("Unexpected registry")
    algorithm, encoded = pkg["integrity"].split("-", 1)
    path = vendor / (hashlib.sha256(url.encode()).hexdigest()[:24] + ".tgz")
    raw = path.read_bytes() if path.exists() else urllib.request.urlopen(url,timeout=45).read()
    if base64.b64encode(hashlib.new(algorithm,raw).digest()).decode() != encoded:
        raise ValueError("Lock integrity mismatch: " + name)
    path.write_bytes(raw)
    return (name,path.name)

with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
    index = dict(entry for entry in pool.map(freeze,packages.items()) if entry)
(vendor / "index.json").write_text(json.dumps(index,indent=2,sort_keys=True)+"\n")
print("Vendored",len(index),"locked package paths.")
