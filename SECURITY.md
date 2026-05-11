# Security Policy

## Reporting Vulnerabilities

Please do not open public issues for vulnerabilities or leaked credentials.

Report security concerns privately to the maintainers listed in the repository profile. Include:

- A short description of the issue.
- Steps to reproduce, if applicable.
- Impact and affected versions or commits.

## Secrets

OpenStream uses local environment variables for API keys. Never commit `.env.local`, model credentials, private recordings, or personal media.

If a key is pasted into logs, issues, screenshots, or chat, rotate it immediately.
