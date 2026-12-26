# SulcalMapper Web

A research app that tries to name the main sulci and gyri on an MRI scan when a brain tumour has pushed them aside.

**[Open the online viewing demo](https://rasan17.github.io/sulcalmapper-web/)**

**[Download SulcalMapper Desktop for Mac](https://github.com/Rasan17/sulcalmapper-web/releases/tag/desktop-v1.0)** (1.17 GB; Apple chip, M1 or later; macOS 14 or later)

> **For education and research only.** Not validated. Not for clinical use or clinical decision-making. It often misses sulci close to a tumour, and it does not show where speech or movement is.

| | Online demo | Mac app |
|---|---|---|
| Where it runs | Any modern browser | Your own Mac |
| Scan | One public example | Your own choice |
| Naming the sulci and gyri | Already done | Done on your Mac |
| Adding your own scan | No | Yes, and it never leaves your Mac |

## What is in this repository

The web app: its browser pages (`web/`), its small local server (`server.py`, `scans.py`, `surfaces.py`) and the online demo (`docs/`).

The naming engine is **not** among these files, so the web app will not name new scans from them alone. To name your own scans, use the Mac app above, which has the engine inside. There is no Windows version.

The Mac app is not registered with Apple, so your Mac will block it at first. `READ ME FIRST.txt`, inside the download, explains what to do.

## Credits

- Concept, clinical question and direction: Dr Ganesalingam Narenthiran, Neurosurgeon
- Code: Claude (Anthropic)
- Gyrus labelling: [FastSurfer](https://github.com/Deep-MI/FastSurfer) (Deep-MI Lab). Tumour filling: FastSurfer-LIT
- Example scan: the ReMIND collection, The Cancer Imaging Archive, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes made: resampled, tumour outline, names, colours and 3D surfaces added

## References

1. Juvekar P, et al. ReMIND, Version 1 [dataset]. The Cancer Imaging Archive, 2023. https://doi.org/10.7937/3RAG-D070
2. Juvekar P, et al. ReMIND: The Brain Resection Multimodal Imaging Database. *Scientific Data* 2024. https://doi.org/10.1038/s41597-024-03295-z
3. Pollak C, et al. FastSurfer-LIT. *Imaging Neuroscience* 2025. https://doi.org/10.1162/imag_a_00446

© 2026 Ganesalingam Narenthiran. All rights reserved. See [LICENSE.txt](LICENSE.txt).
