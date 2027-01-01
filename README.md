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

## Limitations

- West African legal output is decision support, not a substitute for a licensed lawyer.
- This device has no OCR, so image-only PDFs are reported rather than silently guessed.
- Image and video generation requires a separate media plugin and an external provider API key (Google Gemini API recommended); the key is not stored in this repository.
