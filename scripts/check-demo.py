"""Check every encoded frame against separate app and caption reference images."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path


def run(args, cwd):
    result=subprocess.run(args,cwd=cwd,capture_output=True,text=True,timeout=120)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"{args[0]} exited with {result.returncode}")


def scores(path):
    lines=path.read_text().splitlines()
    result=[]
    for i,line in enumerate(lines,1):
        match=re.search(r"n:(\d+)\s+Y:([0-9.]+)",line)
        if not match or int(match[1])!=i:
            raise ValueError("Incomplete FFmpeg frame metrics")
        result.append(float(match[2]))
    return result


def verify(media,reference,geometry,vtt):
    data=json.loads(geometry.read_text())
    layout=data["layout"]
    cues=data["cues"]
    width=layout["widthPx"]
    split=layout["screenHeightPx"]
    height=split+layout["captionHeightPx"]
    if (width,split,height)!=(1920,960,1080) or (layout["referenceColumns"],layout["referenceRows"])!=(2,5):
        raise ValueError("Unexpected screen or caption dimensions")
    if len(cues)!=10 or cues[0]["from"]!=0 or cues[-1]["to"]!=54:
        raise ValueError("Incomplete demo timeline")
    stamp=lambda sec: f"00:{sec//60:02d}:{sec%60:02d}.000"
    expected_vtt="WEBVTT\n\n"+"\n\n".join(stamp(c["from"])+" --> "+stamp(c["to"])+"\n"+c["text"] for c in cues)+"\n"
    if vtt.read_text()!=expected_vtt:
        raise ValueError("Sidecar captions differ from the recorded timeline")
    for i,cue in enumerate(cues):
        if cue["from"]!=(cues[i-1]["to"] if i else 0) or not cue["from"]<=cue["sampleAt"]<cue["to"]:
            raise ValueError("Gap in the cue timeline")
        ink=cue["captionInkPx"]
        if not (split<ink["top"]<ink["bottom"]<height and 0<ink["left"]<ink["right"]<width):
            raise ValueError("Caption extends outside its own strip")
        targets=cue["appTargetBoundsPx"]
        if cue["sampleAt"] in (8,27,46) and not {"policyButton","navNote","explanation"}<=targets.keys():
            raise ValueError("Missing reconciliation controls at the reported time")
        if any(not 0<=r["top"]<r["bottom"]<split for r in targets.values()) or cue["minTargetClearancePx"]<=0:
            raise ValueError("App control clipped at the picture boundary")
        if cue["appFramesChecked"]!=(cue["to"]-cue["from"])*data["captureFps"]:
            raise ValueError("Incomplete browser geometry sampling")

    with tempfile.TemporaryDirectory(prefix="b20-demo-check-") as temp:
        folder=Path(temp)
        run(["ffmpeg","-v","error","-i",str(reference),"-vf","untile=2x5","-fps_mode","passthrough",
             "-frames:v","10","ref-%02d.png"],folder)
        if len(list(folder.glob("ref-*.png")))!=len(cues):
            raise ValueError("Incomplete reference sheet")
        timeline=["ffconcat version 1.0"]
        for i,cue in enumerate(cues,1):
            timeline.extend([f"file 'ref-{i:02d}.png'","duration "+str(cue["to"]-cue["from"])])
        timeline.append("file 'ref-10.png'")
        (folder/"timeline.ffconcat").write_text("\n".join(timeline)+"\n")
        # Compare luminance in each region independently. The reference sheet was
        # created from the clean Chromium captures and separate subtitle artwork.
        graph=(
            "[0:v]scale=640:360:flags=area,format=yuv420p,setsar=1,split=2[a][b];"
            "[1:v]fps=24,format=yuv420p,setsar=1,split=2[c][d];"
            "[a]crop=640:320:0:0[u1];[c]crop=640:320:0:0[u2];"
            "[u1][u2]ssim=stats_file=app.log:shortest=1[ui];"
            "[b]crop=640:40:0:320[s1];[d]crop=640:40:0:320[s2];"
            "[s1][s2]ssim=stats_file=caption.log:shortest=1[cc]"
        )
        run(["ffmpeg","-v","error","-i",str(media),"-f","concat","-safe","0","-i","timeline.ffconcat",
             "-filter_complex",graph,"-map","[ui]","-map","[cc]","-f","null","-"],folder)
        app=scores(folder/"app.log")
        caption=scores(folder/"caption.log")
    frames=cues[-1]["to"]*24
    if len(app)!=frames or len(caption)!=frames:
        raise ValueError(f"Expected {frames} decoded frames, measured {len(app)}/{len(caption)}")
    for name,values,threshold in [("app",app,.985),("captions",caption,.98)]:
        worst=min(values)
        if worst<threshold:
            raise ValueError(f"{name} differs from the clean reference at {values.index(worst)/24:.3f}s: {worst:.6f}")
    reported=[]
    for cue in cues:
        at=cue["sampleAt"]
        if at in (8,27,46):
            targets=cue["appTargetBoundsPx"]
            reported.append({"seconds":at,"appSsimY":app[at*24],"captionSsimY":caption[at*24],
                             "buttonBottomPx":targets["policyButton"]["bottom"],"explanationBottomPx":targets["explanation"]["bottom"],
                             "navNoteBottomPx":targets["navNote"]["bottom"],"stripStartsPx":split})
    return {"passed":True,"decodedFramesCompared":frames,"appCaptureFramesChecked":sum(c["appFramesChecked"] for c in cues),
            "appRowsInclusive":[0,split-1],"captionRowsInclusive":[split,height-1],"minAppSsimY":min(app),"minCaptionSsimY":min(caption),
            "minTargetClearancePx":min(c["minTargetClearancePx"] for c in cues),"reportedTimes":reported,
            "mediaSha256":hashlib.sha256(media.read_bytes()).hexdigest(),"referenceSha256":hashlib.sha256(reference.read_bytes()).hexdigest()}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key,default in [("media","docs/demo_b20_sentinel_1080p.mp4"),("reference","verification/demo-layout-reference.png"),
                        ("geometry","verification/video.json"),("vtt","docs/demo_captions.vtt")]:
        parser.add_argument(key,nargs="?",type=Path,default=Path(default))
    parser.add_argument("--keyframes",type=Path,help="Export the decoded 8 s, 27 s and 46 s frames in reading order")
    args=parser.parse_args()
    report=verify(*(getattr(args,k).resolve() for k in ("media","reference","geometry","vtt")))
    if args.keyframes:
        frames="+".join(f"eq(n,{r['seconds']*24})" for r in report["reportedTimes"])
        run(["ffmpeg","-v","error","-y","-i",str(args.media.resolve()),"-vf",f"select='{frames}',scale=960:540:flags=area,tile=1x3:padding=6",
             "-frames:v","1",str(args.keyframes.resolve())],Path.cwd())
    print(json.dumps(report,indent=2))
