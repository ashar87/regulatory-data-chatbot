# Ask the data: a chat assistant for public regulatory filings

A personal prototype exploring one question: what if you could ask a regulatory data portal for what you need in plain English, instead of filling in a search form?

> **Unofficial demo.** This is not an FCA product, and it is not endorsed by or affiliated with the Financial Conduct Authority. The layout imitates [data.fca.org.uk](https://data.fca.org.uk) to show how an assistant could sit alongside it. Check any answer against the official portal before relying on it.

![The demo portal showing National Storage Mechanism search results for Barclays](docs/screenshot.jpg)

## The idea

Public filings are open to everyone, but finding the right one takes some know-how: which register to use, which fields to fill in, and which of thousands of results matters. Here a language model does that part. It chooses a search, runs it against live public data and explains what came back, with links to the source documents.

Questions it is designed to handle:

- "Show me recent Barclays filings"
- "Find documents mentioning climate risk"
- "What are the key risks in this annual report?"

## What it does

- **Tool calling:** the model picks between searches by company name, LEI or document text in the National Storage Mechanism (NSM), plus lookups in FIRDS (instruments) and FITRS (transparency data)
- **Reads documents:** pulls text from PDF filings to answer questions about their contents
- **Narrows broad questions:** searches first, then asks which filing type or year you meant
- **Stays on topic:** filters out unrelated questions and common prompt injection attempts
- **Streams answers,** showing what it is doing while it works

There are also conventional search pages for NSM, FIRDS and FITRS.

## How it works

```
Chat widget ──> /api/chat ──> input filter ──> language model
                                                  │  ▲
                                       tool calls │  │ results
                                                  ▼  │
                                   NSM · FIRDS · FITRS · PDF text
              <── streamed answer
```

The model is Gemini 2.5 Flash. AWS Bedrock can be used as the primary model instead, with Gemini as the fallback.

Built with Next.js 14 (App Router), TypeScript and Tailwind CSS.

## Run it locally

You need Node.js and a Gemini API key.

```bash
npm install
cp .env.example .env.local   # then add your key
npm run dev
```

Open http://localhost:3000.

## Limitations

- The data comes from the endpoints behind the public portal, not a documented developer API. They can change without notice and may refuse requests, particularly from cloud hosting.
- Short selling data is not connected yet.
- Caching and rate limiting are held in memory, so they reset when the server restarts.
- This is a prototype, not production software.
