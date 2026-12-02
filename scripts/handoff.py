"""Render the review handoff, with a detached copy for the sealed archive."""
import argparse
import hashlib
import json
import re
from pathlib import Path

parser=argparse.ArgumentParser()
parser.add_argument("--receipt",type=Path)
parser.add_argument("--final",action="store_true")
parser.add_argument("--detached",action="store_true",help="Format local paths for a copy next to the ZIP")
parser.add_argument("--out",type=Path,default=Path("Gemini交付.md"))
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
def read(f):
    return json.loads((root/f).read_text())
def digest(f):
    return hashlib.sha256((root/f).read_bytes()).hexdigest()
test=read("verification/test-results.json")
qa=read("verification/qa_20261202.json")
video=read("verification/video.json")
live=read("verification/public-protocol-balance.json")["receipt"]
wire=read("verification/mcp-stdio.json")
out=["# B20 Stock Sentinel · Gemini 复核交付",
     "",
     "解压后双击 [离线终端](dist/offline.html) 即可看到 SNDKc 的 8 股换算和每股 $100 的模拟。点击 Reconcile SNDKc 切换价格口径，再点 Check SNDKc policy 复核同一持仓。[54 秒实机演示](docs/demo_b20_sentinel_1080p.mp4) · [参赛文案](docs/SUBMISSION_PACK.md)",
     "",
     "## 两个会改变评审结论的事实",
     "",
     "- Coinbase 默认分页返回 100 条。2026-12-02 02:24:38 UTC 的五页快照共 435 个唯一合约，173 个有正供应。首页 10/100、全量 13/435 有 API NAV。雷达默认展示首页，并支持全量检索。[冻结快照](data/b20_snapshot_20261202.json)",
     "- Coinbase 的 token NAV 已含倍率。SNDKc 每枚代表 8 份，按冻结 NAV 估值为 $725.37839688。若把本地模拟每股 $100 直接乘一枚代币数量，会把 $800 算成 $100，少算 87.50%。同一模拟中 PMc 少算 35.85%，其真实 API NAV 缺失，美元价值保留为空。[Base 定价说明](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks) · [Chainlink 计算依据](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase)",
     "",
     "## 实机与工程回执",
     "",
     "| 项目 | 已验证结果 | 证据 |","| --- | --- | --- |",
     f"| 引擎、CLI、MCP | Vitest {test['passed']} 项通过，{test['failed']} 失败，{test['skipped']} 跳过 | [逐项结果](verification/test-results.json) |",
     f"| Stdio | 独立子进程完成 {sum('response' in f for f in wire['frames'])} 次请求/应答与一次初始化通知，覆盖全部 6 个只读工具 | [原始 JSON-RPC 往返](verification/mcp-stdio.json) · [线上 MCP](verification/mcp-live.json) |",
     f"| 导出 | {qa['additional']['fullExport']['rows']} 行 × {qa['additional']['fullExport']['fieldsPerRow']} 字段逐一相等，保留 null 和空字符串，实时双格式导出也通过 | [JSON](verification/reconciliation.json) · [CSV](verification/reconciliation.csv) · [线上浏览器](verification/browser-live.json) |",
     f"| Base 主网 | 区块 {int(live['block'],16):,} 的公开 Uniswap v4 协议合约持有 15.62881306 枚 SNDKc，链上返回 125.03050448 份。余额、倍率、供应和 Chainlink 轮次均绑定该块 | [非零持仓](verification/public-protocol-balance.json) · [主网与 Sepolia 回执](verification/live-rpc.json) |",
     f"| 录像 | H.264，1920 × 1080，{float(video['video']['format']['duration']):.0f} 秒，24 fps，{video['burnedInEnglishCues']} 段英文画内字幕 | [视频参数](verification/video.json) · [字幕文本](docs/demo_captions.vtt) |",
     f"| 字幕遮挡复验 | 实际操作画面占上方 960 px，英文字幕独占下方 120 px。成片 {video['decodedLayoutCheck']['decodedFramesCompared']} 帧分别核对画面与字幕。第 8、27、46 秒的按钮、估值说明和 NAV 提示均完整可见 | [成片 8、27、46 秒实帧](verification/demo-08-27-46.png) · [十段原始画面对照](verification/demo-layout-reference.png) · [逐项回执](verification/video.json) |",
     "| 风控跨页 | CRCLc 1 枚按冻结 NAV 计为 $48.92999464。设 $10 上限，往返估值页后仍为 BLOCK / POSITION_CAP_EXCEEDED。MCP 参数与导出字段逐一相等，未填完的阈值也保留 | [四档回归](verification/qa_20261202.json) |",
     "| 搜索和键盘 | 搜索 PMc 后，详情与估值入口都指向 PMc。空结果只提供清除筛选。首页 100 格和全量 435 格均占一个 Tab 停靠点，可用方向键和 Home、End 选择 | [四档回归](verification/qa_20261202.json) |",
     "| 第三方授权 | 原创代码 MIT，依赖和字体保留各自授权，单文件 HTML 内嵌第三方声明 | [NOTICE](NOTICE) · [构建分发声明](dist/THIRD_PARTY_LICENSES.txt) |",
     "",
     "| Chromium 视口 | Console 错误 | 页面错误 | 横向溢出 | 截图 |",
     "| --- | ---: | ---: | ---: | --- |"]
for v in qa["viewports"]:
    out.append(f"| {v['width']} × {v['height']} | {v['console_errors']} | {v['page_errors']} | {v['horizontal_overflow_px']} px | [截图](verification/{v['screenshot']}) |")
out+=["","桌面和两档手机首屏均可见 SNDKc 估值入口与策略页裁决。单文件从磁盘打开时外部请求数为 0，Live setup 与钱包入口提供本地服务启动命令。断网后仍可切换终端与导出。慢网测试让实时 API 挂起至真实超时，随后显示冻结来源并关闭实时放行。模拟 403、超时、坏 hex、零价和负价均有独立用例。[浏览器验收](verification/qa_20261202.json)",
      "","## 复跑与发布交接","",
      "本机从全新目录用附带的 npm 包离线安装。macOS arm64 已实测。包内也带 Linux x64 原生依赖，本次未在 Linux 实机验收。在线审计需要访问公共 npm advisory 服务，记录反映执行时点。步骤与 MCP、CLI 参数见 [README](README.md)。",
      "",
      "参赛截止为 2026-12-12 23:59 UTC，即北京时间 12 月 13 日 07:59。12 月 2 日官网入口指向报名表；最终交件表字段以届时官网为准。外部发布由主理人完成。Loom、公开代码仓、X 帖与正式表单状态均为待发布或待提交。主网读数为真实 RPC，录像内改阈值和每股价格为本地演练。[官方活动](https://www.base.org/stocksmaxxing) · [官方规则](https://www.base.org/stocksmaxxing/rules)",
      "",
      "Read-only research & agent guardrail tool only; Coinbase B20 tokenized stocks are available only to eligible non-US jurisdictions; no trading execution or custody",
      "","## SHA-256","",
      f"- 冻结数据 `{digest('data/b20_snapshot_20261202.json')}`",
      f"- 演示 MP4 `{digest('docs/demo_b20_sentinel_1080p.mp4')}`",
      "- 包内每个文件由顶层 [SHA256SUMS](SHA256SUMS) 覆盖，清单自身由外层 ZIP 校验覆盖。"]
if args.receipt:
    r=json.loads(args.receipt.read_text());assert r["passed"];c=r["checks"]
    out+=["",f"- 产品负载摘要 `{c['manifest']['productPayloadSha256']}`，覆盖代码、快照、依赖、生产构建与演示，排除交付说明和解包回执本身。"]
    if args.final:
        out+=["",f"**最终 ZIP**　`{r['archive']}`  ",f"**最终 ZIP SHA-256**　`{r['archiveSha256']}`  ",f"**归档大小**　{r['bytes']:,} 字节"]
    else:
        out+=["","归档自身的最终 SHA-256 与封包后的第二次复验记录随 ZIP 同目录分发。下列回执来自封包前相同产品负载的第一次空目录解包。"]
    out+=["","## 空目录独立复验","",
          f"{r['platform']}，{c['runtime']['node']}，npm {c['runtime']['npm']}。重新校验 {c['manifest']['verifiedFiles']} 个清单文件。空缓存离线安装通过，{c['vitest']['passed']} 项测试全部通过。Vite 重新构建所得 {c['productionBuild']['byteIdenticalFiles']} 个生产文件与包内逐字节相同。四档 Chromium、独立磁盘 HTML、超时降级和视频完整解码均通过。",
          "",f"全量 npm audit {c['fullAudit']['metadata']['vulnerabilities']['total']} 条，生产 npm audit {c['productionAudit']['metadata']['vulnerabilities']['total']} 条。隐私扫描覆盖 {c['privacy']['archiveFiles']} 个归档文件及 npm 包内 {c['privacy']['upstreamMembersScanned']} 个成员，命中 {len(c['privacy']['findings'])} 条。本机路径、凭据特征及私人文件名的实际检查范围列在回执中。",
          "","<details><summary>完整机读回执</summary>","","~~~json",json.dumps(r,ensure_ascii=False,indent=2),"~~~","","</details>"]
if args.detached:
    if not args.final or not args.receipt:
        parser.error("--detached requires a final archive receipt")
    boundary=out.index("~~~json")
    relative=re.compile(r"\[([^\]\n]+)\]\((?!https?://)([^)\n]+)\)")
    def inside_zip(match):
        return f"{match[1]}（`{match[2]}`）"
    out[:boundary]=[relative.sub(inside_zip,line) for line in out[:boundary]]
    archive=r["archive"]
    out[2:2]=[f"[完整离线交付包]({archive}) · [ZIP 的 SHA-256 校验文件]({archive}.sha256)",
              "", "下文的项目文件路径均从解压后的根目录起算。", ""]
args.out.write_text("\n".join(out)+"\n",encoding="utf-8")
