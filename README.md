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

The bundle also registers two Google Gemini tools:

- `gemini_generate_image` — text-to-image with Imagen or a Gemini image model.
- `gemini_generate_video` — text-to-video with Veo; long jobs return a pending operation name to resume.

Both need a Gemini API key. Get one at <https://aistudio.google.com/apikey> and save it as a single line in `$DSH_HOME/gemini-api-key`, or set `GEMINI_API_KEY` in the Host environment. Without a key the tools return a clear configuration error. Generation is billed by Google.

## Limitations

- West African legal output is decision support, not a substitute for a licensed lawyer.
- This device has no OCR, so image-only PDFs are reported rather than silently guessed.
- The Gemini key is never stored in this repository.
