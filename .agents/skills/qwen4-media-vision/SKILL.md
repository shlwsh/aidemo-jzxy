---
name: qwen4-media-vision
description: >-
  Analyze local images, screenshots, diagrams, animated GIF/WebP, and videos (MP4/MOV/MKV/WebM/AVI)
  using a LAN or local Qwen4 multimodal endpoint (default Atlas qwen4-35b-a3b-mtp, fallback Ollama
  qwen4:35b-a3b-q4_K_M) with SHA-256 disk caching, zero cloud vision token cost, and automatic QA flagging.
  Use whenever inspecting images, UI screenshots, rendered document/slide previews, screen recordings,
  demo videos, or media directories, or when the user asks to parse images/videos with Qwen4.
---

# Qwen4 Media Vision (Standalone & Portable)

Self-contained Python 3 skill for parsing **images and videos** via a local/LAN OpenAI-compatible Qwen4 multimodal server (primary Atlas `qwen4-35b-a3b-mtp`, fallback Ollama `qwen4:35b-a3b-q4_K_M`), with **zero project-engine dependencies**, automatic proxy bypass, SHA-256 disk caching, malformed-JSON recovery, and QA flagging.

> **Direct Copy-Install to Any Project**: Copy this entire `qwen4-media-vision/` folder into `<target-repo>/.agents/skills/qwen4-media-vision/` (or user-global `~/.agents/skills/` / `~/.cursor/skills/`). No `npm install` or `pip install` required for images; Python 3.9+ standard library works out of the box.

In this repository, run `pnpm ppt qa <media> --vision` from `win-ppt-engine/` to use this same client with its media options and cache. To query selected pages of a PPTX, use `pnpm ppt qa <deck.pptx> --vision --vision-pages 3,8-10 --prompt "Check for clipped text"`. [PPT QA commands](../ppt-engine-qa/SKILL.md)

## Quick Commands

Run `scripts/qwen4_media_vision.py` relative to this skill directory (replace `<SKILL_DIR>` with `.agents/skills/qwen4-media-vision` or the installed path):

```bash
# 1. Verify LAN/local endpoint connectivity (auto-probes Wi-Fi LAN, Wired LAN, 127.0.0.1)
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py --check --auto-endpoint

# 2. Analyze a single image (cached by SHA-256 in .cache/qwen4-media-vision/)
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py path/to/screenshot.png

# 3. Analyze an image with a targeted custom question
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py path/to/ui.png \
  --prompt "检查界面是否存在文字截断、重叠或报错提示" --json

# 4. Batch-screen a directory of images/videos and save JSON report
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py path/to/media_dir/ \
  --auto-endpoint --out ./temp/media-vision.json

# 5. Analyze a video or animated GIF (high-accuracy per-frame + timeline synthesis)
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py path/to/demo.mp4 \
  --video-mode frames --max-frames 6 --save-frames ./temp/frames/ --out ./temp/video.json

# 6. Fast video overview (single-request timestamped contact sheet; requires Pillow)
python3 <SKILL_DIR>/scripts/qwen4_media_vision.py path/to/demo.mp4 \
  --video-mode contact-sheet --max-frames 6
```

## Token-Saving Workflow (Qwen4 + Subagent Policy)

1. **Always screen with local Qwen4 before opening media in the primary cloud model**:
   - Single image/video: use `pnpm ppt qa <media> --vision` in this repository or `qwen4_media_vision.py` in standalone installations. Read the structured JSON (`summary`, `keyElements`, `ocrText`, `timeline`, `containsSensitiveInfo`).
   - Batch directories (≥5 images) or multi-video sets: delegate execution and `media-vision.json` triage to a lightweight subagent (`flash` / `research`), returning only the compact summary and `qaSummary.recommendedInspectLabels`.
2. **Escalate selectively**: Only open raw images or saved keyframes (`--save-frames`) in the primary model when `qaSummary.flaggedItems` flags an issue (`sensitive-info`, `parse-fallback`, `empty-ocr`) or when pixel-level visual design sign-off is explicitly needed (typically ≤3 frames).
3. **Cache reuse**: Identical files with the same model, `--max-edge`, and `--prompt` hit the SHA-256 disk cache. The default `.cache/qwen4-media-vision/` is under the project root when detected, so the direct script and media QA share entries from project subdirectories. Pass `--refresh` to force re-analysis.

## Endpoint & Runtime Configuration

- **Repo `.env` (recommended)**: Place config in the project-root `.env` (see `.env.example`). The skill auto-loads the nearest repo `.env` on startup (does not override already-exported shell vars). Same keys are shared with `win-ppt-engine` (`pnpm ppt vision` / `ppt qa --vision`).

```dotenv
# Primary: Atlas (see docs/sop/Qwen4-Atlas局域网访问手册_v1.0_20261215.md)
QWEN4_VISION_ENDPOINT=http://172.19.50.70:11435/v1
QWEN4_VISION_MODEL=qwen4-35b-a3b-mtp
QWEN4_VISION_API_KEY=atlas
PPT_VISION_BASE_URL=http://172.19.50.70:11435/v1
PPT_VISION_MODEL=qwen4-35b-a3b-mtp
PPT_VISION_API_KEY=atlas
# Fallback: legacy Ollama
QWEN4_VISION_FALLBACK_ENDPOINT=http://172.19.49.159:11435/v1
QWEN4_VISION_FALLBACK_MODEL=qwen4:35b-a3b-q4_K_M
QWEN4_VISION_FALLBACK_API_KEY=ollama
NO_PROXY=172.19.50.70,192.168.100.10,172.19.49.159,192.168.100.11,127.0.0.1,localhost
```

  Net pick (Atlas): Wi-Fi → `172.19.50.70`; wired → `192.168.100.10`. Legacy Ollama: `172.19.49.159` / `192.168.100.11`.
- **Endpoint priority**: `--endpoint` > `QWEN4_VISION_ENDPOINT` > `PPT_VISION_BASE_URL` > Atlas default `http://172.19.50.70:11435/v1`.
- **Failover**: Without an explicit `--endpoint`, `--check` / analysis probes primary then `QWEN4_VISION_FALLBACK_*` then built-in Atlas/Ollama alternates (each with its own model/key).
- **Auto-probe (`--auto-endpoint`)**: Same failover chain, bypassing system proxies automatically.
- **Model / Key / Cache env overrides**: `QWEN4_VISION_MODEL` (`qwen4-35b-a3b-mtp`), `QWEN4_VISION_API_KEY` (`atlas`), `QWEN4_VISION_CACHE_DIR`, `QWEN4_FFMPEG_BIN`.
- **Optional media decoders**:
  - Images: pure stdlib works immediately; `Pillow` enables automatic `--max-edge 1280` resizing and animated `.gif`/`.webp` decoding.
  - Videos (`.mp4`/`.mov`/`.mkv`/`.webm`/`.avi`): auto-detects capable `ffmpeg` (`mjpeg`/`png` support via PATH, `QWEN4_FFMPEG_BIN`, `imageio-ffmpeg`, or `--ffmpeg`), then `cv2` (`opencv-python`), `av` (`PyAV`), and finally zero-install headless `google-chrome` / `chromium` (`<video>` + `<canvas>`).

For full output JSON schema, video mode trade-offs, and error troubleshooting, read [reference.md](reference.md).
