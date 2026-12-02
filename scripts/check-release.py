"""Verify an immutable ZIP in a new directory. Emit a path-sanitized, detached JSON receipt."""
import argparse
import hashlib
import io
import json
import os
import pathlib
import platform
import re
import subprocess
import tarfile
import tempfile
import zipfile
from datetime import datetime, timezone

parser = argparse.ArgumentParser()
parser.add_argument("archive", type=pathlib.Path)
parser.add_argument("--receipt", required=True, type=pathlib.Path)
args = parser.parse_args()
zip_path = args.archive.resolve()
output = args.receipt.resolve()
sha = lambda b: hashlib.sha256(b).hexdigest()
utc = lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
receipt = {"archive": zip_path.name, "archiveSha256": sha(zip_path.read_bytes()), "bytes": zip_path.stat().st_size,
           "startedAt": utc(), "platform": platform.system() + " " + platform.machine(), "checks": {}, "passed": False}
checks = receipt["checks"]
blocked_names = {".env", ".git", "node_modules", ".work", ".npmrc", ".DS_Store", "order_claims.json", "进度.md"}
patterns = {
    "home directory": os.fsencode(str(pathlib.Path.home()) + "/"),
    "machine temporary path": b"/private/var/" + b"folders/",
}
secrets = [
    re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----\s+[A-Za-z0-9+/=\r\n]{100,}"),
    re.compile(rb"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{55,}|xox[baprs]-[0-9]{8,}-[A-Za-z0-9-]{15,}|sk-(?:proj-)?[a-zA-Z0-9_-]{40,})\b"),
]
def privacy(z, names):
    findings, nested_count = [], 0
    def scan(name, data):
        for label, needle in patterns.items():
            if needle in data:
                findings.append({"file": name, "kind": label})
        if any(p.search(data) for p in secrets):
            findings.append({"file": name, "kind": "credential pattern"})
    for name in names:
        if set(pathlib.PurePosixPath(name).parts) & blocked_names:
            findings.append({"file": name, "kind": "private artifact name"})
        payload = z.read(name)
        if name.endswith(".tgz"):
            with tarfile.open(fileobj=io.BytesIO(payload)) as tgz:
                for member in tgz:
                    if member.isfile():
                        nested_count += 1
                        scan(name + " / " + member.name, tgz.extractfile(member).read())
        else:
            scan(name, payload)
    checks["privacy"] = {"archiveFiles": len(names), "upstreamMembersScanned": nested_count, "findings": findings,
                         "scope": "All ZIP file bodies and regular files in npm tarballs. Checks machine home/temp paths, complete PEM and credential patterns, and private artifact names."}
    if findings:
        raise ValueError("Privacy findings: " + json.dumps(findings[:4]))

try:
    with tempfile.TemporaryDirectory(prefix="b20-release-") as scratch:
        temp = pathlib.Path(scratch)
        work = temp / "Gemini 复验"
        work.mkdir()
        checks["emptyDirectory"] = not any(work.iterdir())
        with zipfile.ZipFile(zip_path) as z:
            names = z.namelist()
            if len(set(names)) != len(names) or any(pathlib.PurePosixPath(n).is_absolute() or ".." in pathlib.PurePosixPath(n).parts for n in names):
                raise ValueError("Invalid archive paths")
            manifest = dict(line.split("  ", 1)[::-1] for line in z.read("SHA256SUMS").decode().splitlines())
            if set(manifest) != set(names)-{"SHA256SUMS"}:
                raise ValueError("Manifest coverage mismatch")
            for n, digest in manifest.items():
                if sha(z.read(n)) != digest:
                    raise ValueError("Manifest hash mismatch: " + n)
            base = "".join(manifest[n]+"  "+n+"\n" for n in sorted(manifest)
                           if n not in {"Gemini交付.md","verification/unpacked-payload.json"})
            checks["manifest"] = {"verifiedFiles": len(manifest), "manifestSha256": sha(z.read("SHA256SUMS")),
                                  "productPayloadSha256": sha(base.encode()), "allEntriesCovered": True}
            privacy(z,names)
            z.extractall(work)
        env = dict(os.environ, NO_COLOR="1", npm_config_cache=str(temp/"npm-cache"))
        env.pop("NODE_PATH", None)
        def run(*argv, override=None):
            result = subprocess.run(argv, cwd=work, env={**env, **(override or {})}, capture_output=True,
                                    encoding="utf-8", errors="replace", timeout=240)
            def clean(s):
                return s.replace(str(work),"<unpacked>").replace(str(temp),"<acceptance-temp>").replace(str(pathlib.Path.home()),"<home>")
            if result.returncode:
                raise RuntimeError(" ".join(argv) + "\n" + clean((result.stderr + result.stdout)[-5500:]))
            return clean(result.stdout)
        checks["runtime"] = {"node":run("node","-v").strip(),"npm":run("npm","-v").strip()}
        checks["offlineInstall"] = {"command":"node scripts/install-offline.mjs", "log":run("node","scripts/install-offline.mjs").strip(),
                                    "cache":"new private empty npm cache", "networkMode":"npm ci --offline --ignore-scripts", "exit":0}
        checks["vitest"] = json.loads(run("node","scripts/test-receipt.mjs"))
        dist = {n:h for n,h in manifest.items() if n.startswith("dist/")}
        build_log = run("npm","run","build")
        rebuilt = {p.relative_to(work).as_posix():sha(p.read_bytes()) for p in (work/"dist").rglob("*") if p.is_file()}
        if rebuilt != dist:
            raise ValueError("Unpacked rebuild differs from distributed production files")
        checks["productionBuild"] = {"exit":0, "byteIdenticalFiles":len(dist), "log":build_log.strip()}
        for name, flags in [("fullAudit",[]),("productionAudit",["--omit=dev"])]:
            audit=json.loads(run("npm","audit",*flags,"--json","--registry=https://registry.npmjs.org"))
            if "error" in audit or audit["metadata"]["vulnerabilities"]["total"]!=0:
                raise ValueError("Advisory audit failed")
            checks[name] = audit
        qa_out=temp/"browser"
        run("node","scripts/browser-qa.mjs",override={"B20_QA_OUT":str(qa_out)})
        checks["browser"] = json.loads((qa_out/"qa_20261202.json").read_text())
        if not checks["browser"]["passed"]:
            raise ValueError("Browser checks failed")
        media="docs/demo_b20_sentinel_1080p.mp4"
        stream=json.loads(run("ffprobe","-v","error","-show_entries","stream=codec_name,width,height,nb_frames:format=duration","-of","json",media))
        run("ffmpeg","-v","error","-i",media,"-f","null","-")
        if stream["streams"][0]["width"]!=1920 or stream["streams"][0]["height"]!=1080 or not 45<=float(stream["format"]["duration"])<=60:
            raise ValueError("Demo format mismatch")
        checks["media"]={"decoded":True,"sha256":manifest[media],"probe":stream}
        checks["media"]["captionLayout"]=json.loads(run("python3","scripts/check-demo.py"))
        checks["snapshot"]={"sha256":manifest["data/b20_snapshot_20261202.json"],"bodyIntegrityCheckedByTest":True}
        receipt["passed"]=True
finally:
    receipt["finishedAt"]=utc()
    output.write_text(json.dumps(receipt,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
print(json.dumps({"archive":receipt["archive"],"sha256":receipt["archiveSha256"],"passed":receipt["passed"],
                  "tests":checks["vitest"]["passed"],"fullAudit":checks["fullAudit"]["metadata"]["vulnerabilities"]["total"],
                  "productionAudit":checks["productionAudit"]["metadata"]["vulnerabilities"]["total"],
                  "payload":checks["manifest"]["productPayloadSha256"]}))
