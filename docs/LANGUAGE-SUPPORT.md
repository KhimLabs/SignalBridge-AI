# Language coverage

Each row describes the listed language as a source. Same-language cards use that language for output. Translation covers that row as a source or target. Mode columns describe live inference evidence for this version. A **PASS** for UI means a complete, non-empty locale resource. **U** means UNVERIFIED for this version. Historical data is scoped in the notes below.

| Language | UI | Detect | Clarify | Same-language card | Translation | Cloud live | Nano online | Nano offline |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| en | PASS | U | U | U | U | U [1] | U | U [4] |
| vi | PASS | U | U | U | U | U [2] | U [3] | U [5] |
| zh | PASS | U | U | U | U | U | U | U |
| hi | PASS | U | U | U | U | U | U | U |
| es | PASS | U | U | U | U | U | U | U |
| fr | PASS | U | U | U | U | U | U | U |
| ar | PASS | U | U | U | U | U | U | U |
| bn | PASS | U | U | U | U | U | U | U |
| pt | PASS | U | U | U | U | U | U | U |
| ru | PASS | U | U | U | U | U | U | U |
| ur | PASS | U | U | U | U | U | U | U |
| id | PASS | U | U | U | U | U | U | U |
| de | PASS | U | U | U | U | U | U | U |
| ja | PASS | U | U | U | U | U | U | U |
| ko | PASS | U | U | U | U | U | U | U |
| tr | PASS | U | U | U | U | U | U | U |
| ta | PASS | U | U | U | U | U | U | U |
| te | PASS | U | U | U | U | U | U | U |
| mr | PASS | U | U | U | U | U | U | U |
| th | PASS | U | U | U | U | U | U | U |
| fa | PASS | U | U | U | U | U | U | U |
| pa | PASS | U | U | U | U | U | U | U |
| sw | PASS | U | U | U | U | U | U | U |
| it | PASS | U | U | U | U | U | U | U |
| fil | PASS | U | U | U | U | U | U | U |
| ms | PASS | U | U | U | U | U | U | U |
| nl | PASS | U | U | U | U | U | U | U |
| pl | PASS | U | U | U | U | U | U | U |
| uk | PASS | U | U | U | U | U | U | U |
| gu | PASS | U | U | U | U | U | U | U |

1. P04 user reports observed Cloud clarification and a card, with a lost fact in the card.
2. A historical Vietnamese Cloud clarification worked. Consistent address remained a quality issue.
3. P04's Chrome session could not start Vietnamese clarification. The browser rejected readiness for that task and pair. This does not establish support across Chrome releases or translation routes.
4. P04 user reports observed an English offline card with changed certainty and a failed English clarification.
5. P02 user reports include an offline Vietnamese-input card with English output. Vietnamese-to-Vietnamese clarification failed historically. Treat the routes separately.

The in-app browser used for this checkpoint reported the local detector was not ready. Its fallback and UI were exercised. The exact Prompt API configuration is checked at runtime. The official [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api) and [Firebase Chrome setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) describe device and browser prerequisites.

[Synthetic fixtures](../checks/multilingual.mjs) exercise all 30 locales and representative cases for role, permission, mixed text, numbers, time, shorthand, negation and tone. These fixtures were generated for testing and are pending review by fluent speakers. Their results establish parser and guard behavior only.

For live rollout, start with English and Vietnamese on both routes. Then sample Spanish for Latin-script ambiguity, Arabic for right-to-left text and decimal glyphs, Japanese for text without word boundaries, and Hindi for Devanagari text. For each available language route, record the exact source and target, whether the device was offline, the measured duration, and a factual review of the output before expanding. Use only synthetic inputs and explicitly approved Cloud previews.
