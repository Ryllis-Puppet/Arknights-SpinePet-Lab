---
target: 首页 R06 实际渲染
total_score: 13
max_score: 24
na_heuristics: 3,5,7,9
p0_count: 0
p1_count: 2
target_identity: "file:C:\\Users\\67554\\Documents\\ChatGPT\\Arknights-SpinePet-Lab\\docs\\product\\visuals\\figma-presence-1280-r06.png"
target_fingerprint: "sha256:2dc9caa54c6dc0c96c2bbf9d3843f572870e45df849663054dbdec2e0d0afa1b"
target_path: "C:\\Users\\67554\\Documents\\ChatGPT\\Arknights-SpinePet-Lab\\docs\\product\\visuals\\figma-presence-1280-r06.png"
timestamp: 2026-11-03T09-08-25Z
slug: docs-product-visuals-figma-presence-1280-r06-png
---
Method: dual-agent (A: homepage_visual_critique · B: homepage_evidence)

Target: docs/product/visuals/figma-presence-1280-r06.png, 1280×720, Figma node 8:2. Operate mode. This is the actual R06 design render, not the production Electron window. Compared against residence-front-snug-v2.png and the user's original SPINE / ARCHIVE reference. No UI/source edits.

Design specificity: the wall-mounted archival cassette is specific to this product and the approved visual direction should be preserved. The implementation loses precision in the relationship between functional text, portrait and outer frame. Keep the front view, warm-grey material and restrained content scope.

## Five priority issues

1. [P1] Functional text is too small and faint. Location: navigation x1024–1190/y240–367, identity explanation x109/y370–394, footer x1087/y680–691. Nav 11px, explanation10px, footer9px; all use light weight and muted #72756b. Nominal contrast on the actual gradient is2.98–3.58:1, below4.5:1 for normal text. Recommendation: nav13–14px Regular and functional status12px; darken functional text to at least4.5:1; keep only nonessential issue/organization labels microscopic. Preserve a lighter large-title weight. Commands: typeset, audit.

2. [P1] The central detail entry has no visible action cue. Location: cassette x495–784/y108–582, and four equally styled nav rows at right. The screenshot looks like an exhibit; it does not show that the cassette opens Service Extraction. Presence differs only subtly from the other nav entries. Recommendation: one restrained VIEW DETAILS cue attached to the cassette or identity module; a small current-section marker in the existing nav. Later validate whole-cassette click, Enter/Space, hover and focus. This static critique does not assert these behaviors are broken or implemented. Commands: clarify, onboard.

3. [P2] The heavy outer hardware undermines the embedded-slot relationship. Location: side rails x495–552 and729–784, lower mechanism y468–580. Broad dark rails, hard highlights and the grey backing rectangle read as a device layered over a wall. The approved reference lets the wall wrap a narrow cassette with a fine uniform mounting seam. Recommendation: narrow and quiet the outer rails, resolve the slot/backing boundary as a real recessed edge, reduce white highlights and concentrate amber on inner edges; retain standard front view and the existing cassette size. Commands: quieter, polish.

4. [P2] The portrait's face is too small relative to its frame. Location: aperture approximately x554–724/y175–462, face x613–662/y260–313. The active character is meant to anchor the homepage, but the50px face competes with dark rails and the bright lower mechanism. Recommendation: retain the official E0 art; test1.25–1.4× crop enlargement and move the crop to establish a clear eye line in the upper portion. Preserve natural ear/shoulder framing and reduce frame contrast before enlarging the overall cassette. Do not substitute generated art. Commands: layout, polish.

5. [P2] Repeated ACTIVE labels blur the state model. Location: left001 / ACTIVE nearx109/y297 and footerLOCAL / ACTIVE nearx1107/y686. The only amber state dot is far from the current identity; local terminal health and active-session state are not distinguished. Recommendation: bind the small amber indicator to the operator's true session state next to its name; use the footer only for a separately supported terminal/source state, otherwise omit the duplicate. Do not invent ONLINE to resemble the reference. Commands: clarify, polish.

## Heuristic scores (4 best)

| # | Heuristic | Score | Basis |
|---|---|---|---|
|1|Status visibility|2|Two ACTIVE labels, weak anchoring|
|2|System/world match|3|Identity and product navigation are meaningful|
|3|Control/freedom|n/a|Static render cannot verify navigation or escape|
|4|Consistency|3|Coherent vocabulary, weak action distinction|
|5|Error prevention|n/a|No interaction/error evidence in this state|
|6|Recognition over recall|2|Core entry requires guessing|
|7|Efficiency/flexibility|n/a|Keyboard and routing not observed|
|8|Aesthetics/minimalism|2|Restrained scope, hardware/portrait imbalance|
|9|Error recovery|n/a|Error state outside this homepage scope|
|10|Help/documentation|1|No minimal detail-entry cue|
|Total||13/24|Static homepage only|

Strengths: front-facing axis and warm wall should remain; four real navigation destinations and limited homepage information avoid option overload. Cognitive load is moderate from deciphering faint text, discovering the cassette entry and interpreting repeated state labels, not from excess content. First-time users may stop at an attractive but unexplained object; low-vision users face small faint functional labels; experts lack a visible detail path, but shortcut behavior was not tested.

Evidence limits: screenshot locally matches the Figma generator and R06 handoff; no assertion that remote Figma has not changed later. Detector attempt on the PNG failed with an ENOENT message despite independently verified file existence; the empty result is unusable, not a clean scan. No DOM, browser overlay, keyboard, focus, responsive or runtime claims. Prior Figma MCP quota prevented a fresh remote capture. Scores are a heuristic review, not usability-test measurements.

Review questions: Which pair should lead later work—frame/portrait or functional typography/entry? Should the VIEW DETAILS cue sit on the cassette edge or in the left identity block? No edits authorized in this critique turn.
