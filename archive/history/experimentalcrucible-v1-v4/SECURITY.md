# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

- Use GitHub's private reporting: open the [Security tab](https://github.com/alexisvalentino/CrucibleFish/security) of this repository and choose **Report a vulnerability**.
- If that button isn't there, open an issue titled "Security contact" with no details, and you'll be given a private way to send them.
- Say what you found, how to reproduce it, and what it could affect (for example API keys, customer data files or the local server).

You should hear back within 7 days. Once a fix is out, the report can be made public, with credit to you if you want it.

## Scope

CrucibleFish is meant to be cloned and run on your own machine with your own API keys. Things worth reporting include:

- a way for an API key to reach the browser, a log or a request
- a way for an uploaded customer file, or anything in it, to leave the browser
- fetched web pages or AI output that can run code or change what the app does
- a way past the optional `CRUCIBLE_API_TOKEN` check or the same-site check on API routes
- text in a run or a web page that gets past the prompt-injection screen and changes what the AI writes

Spending on your own OpenAI or Firecrawl account through your own use is not a vulnerability. If you host the app for other people, follow [Deploying](docs/reference.md#deploying): set `CRUCIBLE_API_TOKEN` and set spending limits with both providers.

## Supported versions

Only the latest commit on `main` gets fixes.
