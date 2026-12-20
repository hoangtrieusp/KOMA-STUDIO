---
title: KOMA STUDIO M1 Multimodal Encoder
emoji: 🧥
colorFrom: indigo
colorTo: slate
sdk: docker
app_port: 7860
pinned: false
---

# KOMA STUDIO — M1 Multimodal Retrieval Encoder (HF Space)

Stateless FastAPI + ONNX Runtime service serving 768-dim L2-normalized text & image embeddings for `apps/api/app/modules/ai_inference/hf_client.py`.

## Required Space Secrets / Variables
- `HF_SPACE_TOKEN`: Bearer token matching Render `HF_SPACE_TOKEN` (keep `/` and `/health` unauthenticated).
- `M1_HUB_REPO_ID`: Hugging Face Model Repo ID holding `wise_ft_a50_vision_fp32.onnx`, `wise_ft_a50_text_fp32.onnx`, `silhouette_adapter.onnx`, and `tokenizer.json`.
- `M1_HUB_REVISION` (optional): pinned commit SHA.
- `HF_TOKEN` (optional): required only if `M1_HUB_REPO_ID` is private.
