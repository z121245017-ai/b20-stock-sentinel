# B20 Stock Sentinel · Agentic Stock Finance

Public submission summary for Base Stocks Maxxing Season. The official campaign lists $21,000 in prizes for Agentic Stock Finance. The campaign page sets the final deadline at December 12, 2026, 23:59 UTC (December 13, 07:59 in Beijing). Its rules require an entrant's public X post with a video and @buildonbase, followed by the official submission form. [Campaign](https://www.base.org/stocksmaxxing) · [Official Rules, sections 5–7](https://www.base.org/stocksmaxxing/rules)

## X draft

> One SNDKc represents eight shares. Its token NAV already includes that multiplier. B20 Stock Sentinel gives agents a read-only MCP check for unit errors, stale feeds and missing filings on Base. Watch the 54-second demo https://github.com/z121245017-ai/b20-stock-sentinel/releases/download/v1.0.0/demo_b20_sentinel_1080p.mp4 @buildonbase

Direct 1080p demo video (54s, burned-in English captions): https://github.com/z121245017-ai/b20-stock-sentinel/releases/download/v1.0.0/demo_b20_sentinel_1080p.mp4 · Live interactive demo: https://z121245017-ai.github.io/b20-stock-sentinel/ · Public repo: https://github.com/z121245017-ai/b20-stock-sentinel . Upload **demo_b20_sentinel_1080p.mp4** for the video. The ten English captions are burned in. **demo_captions.vtt** provides the same text as a separate track.

## Project description

B20 Stock Sentinel is a read-only MCP server, CLI and offline browser terminal for agents researching Coinbase tokenized stocks on Base. It reconciles raw tokens with share equivalents, checks Chainlink token NAV freshness and returns an auditable position-policy verdict with exact integer arithmetic.

**What we built during the season.** We implemented the B20 unit engine, same-block RPC reads, verified Coinbase capture, standard MCP tools, CLI, browser terminal and a reproducible test package. The terminal exposes the difference between a per-share scenario and an issuer-published per-token NAV.

**Evidence for judges.** The dated capture contains 435 contracts, 173 with positive supply, and 13 published token NAVs. A verified mainnet read from the public Uniswap v4 PoolManager returned 15.62881306 SNDKc and 125.03050448 share equivalents at block 64,943,698. The demo opens with the eight-share SNDKc example, switches to the real frozen token NAV, and shows why a $10 cap keeps a $48.93 CRCLc position blocked after returning to the guard. [Unit and price definitions](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks) · [Chainlink methodology](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase)

**Read-only research & agent guardrail tool only; Coinbase B20 tokenized stocks are available only to eligible non-US jurisdictions; no trading execution or custody**

## Google form copy

On December 2 the official campaign's **Apply Now** link opened **Stocks Maxxing | Application Form**. The visible application includes earlier December 5 language in its consent field. The campaign FAQ separately allows final submissions without prior registration and gives the December 12 deadline. A separate final-form field list could not be confirmed from the campaign link. The owner should take the final form link from the campaign when publishing. [Official application](https://docs.google.com/forms/d/e/1FAIpQLSeS8uKavZzuH9-vB6bq3oaOsnxTDsrcLtekLBipzW-9x2A3HQ/viewform) · [Campaign FAQ](https://www.base.org/stocksmaxxing)

| Application field | Copy or selection |
| --- | --- |
| Account email, full name, email address, X handle | Entrant supplies their own identity and contact details |
| Project name | B20 Stock Sentinel |
| Describe your project in 1–2 sentences | Use the two-sentence project description above |
| Current stage | Prototype (working, locally verified, offline demo included) |
| Does your project have a token? | No |
| Entry type | Build New |
| Intended Base track | Agentic Stock Finance |
| Launch partners | None |
| Most valuable support | Feedback on the MCP risk schema and integration testing with Base agent builders. |
| Product or demo URL | https://z121245017-ai.github.io/b20-stock-sentinel/ |
| Why select this project? | An agent can make a unit mistake even when a price looks valid. We demonstrate it on real B20 records, prevent double-counting in official NAV, and ship an offline replay and same-block Base reads that a judge can reproduce. |
| Consent to share contact / project details with partners | Entrant chooses personally |
| Confirmation of rules and conditions | Entrant reads and answers personally |
| Optional partner group section | No partner selected |

| Final-submission material | Value to provide when the field appears |
| --- | --- |
| Track and project title | Agentic Stock Finance · B20 Stock Sentinel |
| Video / demo | https://github.com/z121245017-ai/b20-stock-sentinel/releases/download/v1.0.0/demo_b20_sentinel_1080p.mp4 |
| Public X post | Actual URL of the entrant's post tagging @buildonbase |
| Source URL | https://github.com/z121245017-ai/b20-stock-sentinel after the owner publishes the MIT project |
| What shipped / Base integration | Use the project description and dated evidence above |
| Deployment address, transaction, volume or project token if asked | N/A. The project reads existing issuer and oracle contracts. |
| Team and eligibility | Entrant's actual team and personal attestations |

## Distribution

Include the root **NOTICE** and **LICENSE**, and distribute **dist/THIRD_PARTY_LICENSES.txt** with the web build. The standalone HTML embeds the same third-party notices. The verified API snapshot, live receipts, and simulated examples have separate provenance in the README. [NOTICE](../NOTICE) · [License](../LICENSE)
