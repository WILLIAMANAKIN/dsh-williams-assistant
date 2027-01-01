# WILLIAM's Assistant

A DeepSeek Harness agent preset for legal and document work focused on West African law.

## What it adds

- Agent preset **WILLIAM's Assistant** (`williams-assistant`) in the preset roster.
- Persona for contract review, legal consultation, translation (FR/EN/ZH), report writing, PDF handling with `pypdf`, image analysis with `read_image`, and parallel handling of multiple matters through todo items, subagents and background jobs.
- Tools: file read/write/search, bash, web search/fetch, subagents, jobs, schedule, skills, ask-user, todos, present, document tools.

## Usage

1. Install this bundle through DSH's plugin manager (GitHub spec) or the DSHM plugin installer.
2. Start a new Session and choose the **WILLIAM's Assistant** preset.
3. Send contracts, questions or tasks directly. For PDFs, the assistant extracts text page by page with `pypdf`; scanned image-only PDFs need external OCR.

## Image and video generation

The bundle registers media tools:

- `gemini_generate_image` — text-to-image with a Google Gemini image model (model auto-selected, or pass `model`).
- `gemini_generate_video` — legacy Google Gemini Veo path; only usable if your key actually exposes Veo models (the Gemini Developer API currently does not list them).
- `fal_generate_video` — fal.ai queue API, default `fal-ai/veo3.1/fast` (Veo 3.1 Fast text-to-video). Returns a pending operation string for long jobs and saves the MP4 in the session workspace.

Keys: save the Gemini key to `$DSH_HOME/gemini-api-key` (or set `GEMINI_API_KEY`) and the fal.ai key to `$DSH_HOME/fal-api-key` (or set `FAL_KEY`). Create them at <https://aistudio.google.com/apikey> and <https://fal.ai/dashboard/keys>. Without a key the tools return a clear configuration error. Generation is billed by the provider; fal Veo 3.1 Fast is $0.10/second without audio or $0.15/second with audio for 720p/1080p, with 4, 6 or 8 second durations.

## Limitations

- West African legal output is decision support, not a substitute for a licensed lawyer.
- This device has no OCR, so image-only PDFs are reported rather than silently guessed.
- Keys are never stored in this repository.
